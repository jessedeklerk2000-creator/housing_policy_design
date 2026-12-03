"""Coupled valuation of the mortgage book (Jesse, 1 Dec 2026: 'the portfolio lab must be time dependent of the housing
market'). The snapshot in bank_ledger.ev_vintages freezes today's moving rate and new-loan rate for the rest of each
vintage's life. Here the future comes from the coupled netlist instead, in two ways:

Route 1, simulated (large signal). Today (shock_year) the whole curve moves in parallel by d pp (par_pp). The netlist runs
with the housing market and the ALM desk; the book that is on the balance sheet today then runs off along the simulated
moving rate theta_d(t) and new-loan rate rnew_d(t):
    B_i' = -k_i(t) B_i,  k_i(t) = 1/T_amort + prepay_hazard(c_i, rnew_d(t), theta_d(t)),
    CF_i(t) = (c_i + k_i(t)) B_i(t) until the reset tau_i, the rest at par then.
EV(d) = L{CF_d}(s) at s = r0 + d (r0 = today's new-loan rate, the curve moves by d). Duration and convexity are the first
and second difference of EV(d) at 0 (+-0.1 pp).

Route 2, small signal (frequency domain). The coupled netlist is linearised around today by two runs at +-h. The
cash-flow response to a unit step in the rate, y(t) = dCF/dd, is the step response of the linearised system, so its
Laplace transform is Y(s) = G(s)/s with G the transfer function from the rate to the book's cash flow. With
    EV(d) = L{CF_0 + d y}(r0 + d)   (to first order in the system, exactly in the discounting)
the moments at s = r0 give, with m_j = L{t^j CF_0}(r0) and Y_j = L{t^j y}(r0):
    EV = m0,   D = (m1 - Y0) / m0,   C = (m2 - 2 Y1) / m0.
m1/m0 and m2/m0 are the static (Macaulay) moments; Y0 and Y1 are what the housing market, the desk and prepayment add.
The prepayment option's curvature (softplus) is second order in d, so route 2 shows it only through the operating point;
route 1 has it in full. Both use the same prepayment formula as the netlist (bank_ledger.prepay_hazard).
"""
from __future__ import annotations
from functools import lru_cache
import numpy as np
from .bank_ledger import prepay_hazard, N_VINT, DEMO

CALM = dict(covid_scale=0.0, funding_cut=0.0, premium_pp=0.0, income_hist=0.0)  # as the SOT runs: a calm economy
# The scenario runs as given (the canvas's scenario, or the lab's calm one); beyond the end of the run (year 29) the paths
# hold their last value, reported as beyond_run_years.
SHIFTS = (-2.0, -1.0, -0.5, 0.0, 0.5, 1.0, 2.0)    # pp, route 1 (Claude's choice of grid)
H = 0.1                                                        # pp, route 2 linearisation step (Claude's choice)
DT = 0.01                                                      # years, run-off grid


@lru_cache(maxsize=64)
def _paths(over: tuple, alm_on: bool, housing_feedback: bool, d: float, val_year: float) -> dict:
    """Vintage state at the valuation date (val_year, model years) and the paths of theta and the new-loan rate after it
    (years from then). The scenario in `over` (e.g. an SOT move at shock_year) runs as it is; the move d comes on top."""
    from .bank_netlist import BANK_DEFAULTS, lines, _run, YR
    b = {**BANK_DEFAULTS, **dict(over), "par_pp": d, "par_year": val_year}
    if b["shock_scen"] > 0:   # as bank_netlist.simulate: an SOT shock runs in a calm economy (the canvas shows that run)
        b.update(CALM)
    L, _ = lines(b, alm_on, housing_feedback)
    tr = _run(L)
    t = tr["time"] / YR
    t0 = val_year - 1e-3                                         # just before the move: the book as it is today
    f = lambda k, y: np.interp(y, t, np.nan_to_num(tr[k]))
    u = np.arange(0.0, b["T_fix"] + DT / 2, DT)
    y = val_year + u
    if t[-1] < 28.9 and t[-1] < y[-1]:   # the run broke down before the book has run off
        raise RuntimeError(f"the run stops in model year {t[-1]:.1f} for a move of {d:+.2f} pp (it leaves its valid range)")
    return dict(b=b, u=u, beyond=round(max(0.0, float(y[-1] - t[-1])), 2), B=np.array([f(f"I(Bk_b{i})", t0) for i in range(1, N_VINT + 1)]),
                c=np.array([f(f"I(Bk_cp{i})", t0) for i in range(1, N_VINT + 1)]),
                r0=float(f("I(Bk_rnew)", t0)), theta=f("I(Bk_theta)", y), rnew=f("I(Bk_rnew)", y), uw=f("I(Bk_uw)", y), free=f("I(Bk_psav)", y))


def _cashflow(p: dict, theta: np.ndarray, rnew: np.ndarray, option: bool = True):
    """Run-off of today's vintages along the given paths: continuous cash flow per vintage (on p['u']) and the par
    repayments at the resets. Returns (cf [n, N], lumps [N], tau [N])."""
    b, u = p["b"], p["u"]
    tau = (N_VINT - np.arange(N_VINT) - 0.5) * b["T_fix"] / N_VINT
    bb = b if option else {**b, "pre_beta": 0.0}
    k = 1 / b["T_amort"] + prepay_hazard(p["c"][None, :], rnew[:, None], bb, theta[:, None], p["uw"][:, None], p["free"][:, None])   # [n, N]
    K = np.concatenate([np.zeros((1, N_VINT)), np.cumsum(0.5 * (k[1:] + k[:-1]) * DT, axis=0)])        # integral of k
    B = p["B"][None, :] * np.exp(-K)
    live = u[:, None] <= tau[None, :] + 1e-9
    cf = (p["c"][None, :] + k) * B * live
    lump = np.array([np.interp(tau[i], u, B[:, i]) for i in range(N_VINT)])
    return cf, lump, tau


def _moments(cf, lump, tau, u, s: complex, j: int = 0):
    """L{t^j CF}(s) of the run-off (continuous part + the par repayments), summed over the vintages."""
    w = u ** j * np.exp(-s * u)
    tot = 0.0
    for i in range(cf.shape[1]):
        m = u <= tau[i] + 1e-9
        tot = tot + np.trapezoid(cf[m, i] * w[m], u[m]) + lump[i] * tau[i] ** j * np.exp(-s * tau[i])
    return tot


def coupled(over: dict, alm_on: bool = True, housing_feedback: bool = True, val_year: float | None = None) -> dict:
    """val_year: valuation date in model years (default: shock_year, i.e. today in a calm economy). Cached."""
    return _coupled(tuple(sorted(over.items())), alm_on, housing_feedback, val_year)


@lru_cache(maxsize=64)
def _coupled(over_t: tuple, alm_on: bool, housing_feedback: bool, val_year: float | None) -> dict:
    over = dict(over_t)
    from .bank_netlist import BANK_DEFAULTS
    over = {k: v for k, v in over.items() if k not in ("par_pp", "par_year")}
    if val_year is None:
        val_year = over.get("shock_year", BANK_DEFAULTS["shock_year"])
    val_year = round(float(val_year), 2)
    key = tuple(sorted(over.items()))
    P = {d: _paths(key, alm_on, housing_feedback, d, val_year) for d in sorted(set(SHIFTS) | {H, -H})}
    p0 = P[0.0]
    r0, u = p0["r0"], p0["u"]
    th0, rn0 = p0["theta"][0], r0                                 # today's values (the snapshot freezes these)
    out: dict = dict(shifts=list(SHIFTS), val_year=val_year, beyond_run_years=p0["beyond"], r0_pct=round(100 * r0, 3), theta0_pct=round(100 * th0, 3),
                     balance=round(float(p0["B"].sum()), 3), demo=DEMO, alm_on=alm_on, housing_feedback=housing_feedback)

    def ev(d, theta, rnew, option=True):
        cf, lump, tau = _cashflow(p0, theta, rnew, option)
        return float(_moments(cf, lump, tau, u, r0 + d / 100))

    flat = lambda x: np.full(u.size, x)
    curves = {}
    for opt in (True, False):
        tag = "" if opt else "_fixed"
        curves["snapshot" + tag] = [ev(d, flat(th0), flat(rn0 + d / 100), opt) for d in SHIFTS]
        curves["coupled" + tag] = [ev(d, P[d]["theta"], P[d]["rnew"], opt) for d in SHIFTS]
        # channels: the simulated rate path with today's housing (theta of the run without a move)
        curves["rates_only" + tag] = [ev(d, p0["theta"], P[d]["rnew"], opt) for d in SHIFTS]
    out["ev"] = {k: [round(x, 3) for x in v] for k, v in curves.items()}

    def dc(fn):  # effective duration and convexity from EV at 0 and +-H pp, the runs route 2 also uses (years, years^2)
        e0, ep, em, h = fn(0.0), fn(H), fn(-H), H / 100
        return dict(ev=round(e0, 3), duration=round(-(ep - em) / (2 * h * e0), 3), convexity=round((ep + em - 2 * e0) / (h * h * e0), 2))
    versions = {"snapshot": lambda d, o: ev(d, flat(th0), flat(rn0 + d / 100), o), "coupled": lambda d, o: ev(d, P[d]["theta"], P[d]["rnew"], o),
                "rates_only": lambda d, o: ev(d, p0["theta"], P[d]["rnew"], o)}
    out["route1"] = {k + ("" if o else "_fixed"): dc(lambda d, fn=fn, o=o: fn(d, o)) for k, fn in versions.items() for o in (True, False)}

    # Route 2: small signal. CF_0 on the base run's paths; y from +-H.
    lin = {}
    for opt in (True, False):
        cf0, l0, tau = _cashflow(p0, p0["theta"], p0["rnew"], opt)
        cfp, lp, _ = _cashflow(p0, P[H]["theta"], P[H]["rnew"], opt)
        cfm, lm, _ = _cashflow(p0, P[-H]["theta"], P[-H]["rnew"], opt)
        h = H / 100
        y, ly = (cfp - cfm) / (2 * h), (lp - lm) / (2 * h)
        m = [float(_moments(cf0, l0, tau, u, r0, j)) for j in range(3)]
        Y = [float(_moments(y, ly, tau, u, r0, j)) for j in range(2)]
        tag = "" if opt else "_fixed"
        lin["coupled" + tag] = dict(ev=round(m[0], 3), duration=round((m[1] - Y[0]) / m[0], 3), convexity=round((m[2] - 2 * Y[1]) / m[0], 2),
                                    macaulay=round(m[1] / m[0], 3), macaulay_c=round(m[2] / m[0], 2), Y0=round(Y[0], 3), Y1=round(Y[1], 3))
        if opt:
            # the step response of the book's cash flow (per pp, model units/year) and the frequency response G(jw) = jw Y(jw)
            yt = y.sum(axis=1) / 100
            idx = np.arange(0, u.size, 10)
            out["step_response"] = dict(t=[round(float(u[i]), 2) for i in idx], cf=[round(float(yt[i]), 4) for i in idx],
                                        resets=[round(float(x), 2) for x in tau], lumps_per_pp=[round(float(x) / 100, 4) for x in ly])
            # rates-only channel step response, for the split
            cfp2, _, _ = _cashflow(p0, p0["theta"], P[H]["rnew"], opt)
            cfm2, _, _ = _cashflow(p0, p0["theta"], P[-H]["rnew"], opt)
            out["step_response"]["cf_rates_only"] = [round(float(x), 4) for x in ((cfp2 - cfm2).sum(axis=1) / (2 * h) / 100)[idx]]
            years = np.geomspace(1.5, 40.0, 50)   # cycle length in years (not rad/yr); shorter cycles hit the annual reset grid of the vintages
            G = [1j * (2 * np.pi / T) * _moments(y, ly, tau, u, 1j * 2 * np.pi / T) / 100 for T in years]
            out["freq"] = dict(cycle_years=[round(float(T), 3) for T in years], gain=[round(float(abs(g)), 4) for g in G])
    out["route2"] = lin
    # the linear (route 2) EV curve: EV(d) = L{CF_0}(r0+d) + d Y(r0+d), to second order in d
    L2 = lin["coupled"]
    out["ev"]["linear"] = [round(L2["ev"] * (1 - L2["duration"] * d / 100 + 0.5 * L2["convexity"] * (d / 100) ** 2), 3) for d in SHIFTS]
    out["paths"] = dict(t=[round(float(u[i]), 2) for i in range(0, u.size, 10)],
                        theta_pct={str(d): [round(100 * float(P[d]["theta"][i]), 4) for i in range(0, u.size, 10)] for d in SHIFTS},
                        rnew_pct={str(d): [round(100 * float(P[d]["rnew"][i]), 4) for i in range(0, u.size, 10)] for d in SHIFTS})
    return out
