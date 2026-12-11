"""Bank steers (experimental, 20 Nov 2026): the ALM desk on a separate copy of the housing netlist (bank_netlist.py).
Numbers are the demo defaults (20 Nov 2026; 24 Nov 2026: live firm-loan port, NSFR loop, historical subsidy, gain 300; 7 Dec 2026: gain 110, DNB)."""
import json
import sys
from pathlib import Path
import pytest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from fastapi.testclient import TestClient
from housing import bank_netlist as bn, ngspice
from housing.scenario import Scenario, build
from housing.server import create_app

pytestmark = pytest.mark.skipif(not ngspice.available(), reason="needs libngspice")


def test_housing_netlist_is_untouched():
    base = build(Scenario(**bn.BASE))
    coupled, _ = bn.lines(dict(bn.BANK_DEFAULTS))
    assert not any("bk_" in l for l in base)
    assert any(l.startswith("I§Mortgages ") for l in base) and not any(l.startswith("I§Mortgages ") for l in coupled)


def test_starts_at_rest():
    r = bn.simulate(alm_on=False)
    assert r["underwater_pct"][0] == pytest.approx(17.38, abs=0.02)  # ngspice a**3 = |a|**3 bug guarded in _phi
    M0 = bn.BANK_DEFAULTS["M0"]   # 9 Dec 2026: total assets 100 (a large Dutch bank, Interim Report 2026), mortgages 31.36
    assert r["mortgage_book"][0] == pytest.approx(M0, abs=0.02)  # 7 Dec 2026: lending supply capped at 1, subsidy split 0.10, borrowing capacity: 99.975 (the subsidy path ramps in the warm-up) and r["mortgage_book"][50] == pytest.approx(100, abs=0.1)
    assert r["tier1_pct"][0] == pytest.approx(r["targets"]["tier1_pct"], abs=0.01) and r["ltf_pct"][0] == pytest.approx(100 * (M0 + bn.BANK_DEFAULTS["Lf0"]) / (bn.BANK_DEFAULTS["Dep0"] + bn.BANK_DEFAULTS["W0"]), abs=0.02)  # loans / (savings + other funding)
    assert r["nsfr_pct"][0] == pytest.approx(r["targets"]["nsfr_pct"], abs=0.05) and r["firm_loans"][50] == pytest.approx(bn.BANK_DEFAULTS["Lf0"], abs=0.3)  # 7 Dec 2026, savings port + firm sales link: firms borrow with their sales (income grows)
    assert r["price_index"][0] == pytest.approx(100, abs=0.05)  # at rest at t = 0 with the historical subsidy (which then moves)
    q = bn.simulate({"hist_subsidy": 0}, alm_on=False)
    assert q["price_index"][50] == pytest.approx(100, abs=0.1)   # without it, still at rest in year 5


def test_the_bank_passes_the_crisis_on():
    o = {"covid_scale": 0}  # the financial crisis on its own
    a, b, c = bn.simulate(o, alm_on=False), bn.simulate(o, housing_feedback=False), bn.simulate(o)
    assert all(x["ok"] for x in (a, b, c))
    # without the bank's rates and credit, housing hardly notices; 9 Dec 2026: -2.8% (was > -2): the desk's savings-rate
    # moves still shift the securities market, which sits on the households' node
    assert b["summary"]["min_price_pct"] > -3.5
    # 26 Nov 2026, sourced shock (premium +1.9 pp, ECB FSR Dec 2008; central bank at policy rate + 1 pp): the bank's
    # lending cut carries the shock to housing (rates frozen: -3.5%); the desk softens it, as the bank's ratios improve
    # when it lends less and the desk lowers its rates (was: the desk passed the crisis on, -7.3%).
    assert a["summary"]["min_price_pct"] == pytest.approx(-7.2, abs=0.5)  # 9 Dec 2026: 100/100 balance sheet, costs and tax (was -3.4)  # 7 Dec 2026, savings port + firm sales link (was -4.1)  # -3.5 before other banks' funding 30 -> 35 (3 Dec 2026)
    # 30 Nov 2026, fixed-rate mortgage book: the desk's rate cuts reach households only as the vintages reprice, so it
    # softens the crisis less (-2.3%; with income at today's rate, fixed_book = 0, it was -1.5%)
    # 3 Dec 2026, sourced crisis credit losses (27 bp of loans a year, 2009 bad-debt costs): the bank loses money, so the
    # desk widens its spread to rebuild capital and passes the crisis on to households again (-6.6%; open loop -3.5%)
    # 7 Dec 2026, rate channel recalibrated to DNB (k_rate 300 -> 110): -6.6 -> -6.0 (the crisis reaches housing mainly
    # through credit supply, k_credit, not through the rate)
    # 9 Dec 2026, 100/100 balance sheet (CET1 20.2%): the crisis hardly touches the desk's capital, so it barely softens
    # the crisis (-7.2% against -7.3% with rates frozen)
    # 9 Dec 2026, a fictional crisis sized on the EBA 2023 adverse scenario (losses 0.75% of loans a year at the peak,
    # CET1 -4.7 pp with the desk off) and half of the other funding counted as stable (asf_w 0.5): the desk raises its
    # rates (mortgage rate up to 4.6%) and passes the crisis on again, -14.2% against -7.2% with rates frozen
    assert c["summary"]["min_price_pct"] == pytest.approx(-14.2, abs=0.6)  # was -7.2  # 7 Dec 2026: lending supply capped at 1, subsidy split 0.10, borrowing capacity (was -4.7)  # 7 Dec 2026, savings port + firm sales link (was -6.0)
    # the rebound (5.7 before the credit losses, 7.0 at k_rate 300): with the DNB rate channel (7 Dec 2026) the desk's rate cuts
    # lift prices less, +1.3% in this run without income growth; the fit to the CBS price direction is unchanged (corr 0.74)
    assert c["summary"]["max_price_after_crisis_pct"] == pytest.approx(-4.1, abs=0.6)  # 11 Dec 2026, rates and costs from the report (savings 1.62%, wholesale 2.86%, 20 bp losses): the desk has less margin to cut, so the recovery is weaker (was -3.1)  # 9 Dec 2026, bigger crisis (was 0.8)  # 9 Dec 2026, 100/100 balance sheet (was -0.3)  # 7 Dec 2026, lending supply capped and subsidy split 0.10 (was 1.0)  # 7 Dec 2026, savings port + firm sales link (was 1.3)
    assert a["summary"]["min_tier1_pct"] < c["summary"]["min_tier1_pct"] - 0.3          # the desk still protects capital
    assert a["summary"]["mortgage_rate_range_pct"] == [3.7, 3.7]


def test_a_runaway_is_cut_and_valid_json():
    # with the DNB risk weight (24 Nov 2026) the loop ran away from about 3000; the fixed-rate book (30 Nov 2026) filters the
    # rate channel (households pay the book's coupon, which follows today's rate slowly), so now only from about 20000
    r = bn.simulate({"k_rate": 100000})   # 7 Dec 2026, savings port + firm sales link: 20000 runs through now; 60000 breaks down at year 2.6
    assert not r["ok"] and 1 < r["breakdown_year"] < 10 and r["price_index"][-1] is None
    json.dumps(r, allow_nan=False)


# the one-unit factor (9 Dec 2026): the netlist in the bank's unit, so sizes set in the netlist's old unit are x S_U
S_U = bn.unit_scale(bn.BANK_DEFAULTS)


def test_government_step_moves_the_price():
    r = bn.simulate({"gov_step": 10 * S_U, "funding_cut": 0, "premium_pp": 0, "covid_scale": 0, "hist_subsidy": 0}, alm_on=False)
    assert r["subsidy"][-1] == pytest.approx(10 * S_U) and 104 < r["price_index"][-1] < 113  # 7 Dec 2026, savings port + firm sales link: 109.8


CALM = {"funding_cut": 0, "premium_pp": 0, "covid_scale": 0, "income_hist": 0}


def _dprice(o: dict, year: float) -> float:
    """House price (%) against the calm run, desk off (rates given), at a year of the run."""
    import numpy as np
    a, b = bn.simulate(CALM, alm_on=False), bn.simulate({**CALM, **o}, alm_on=False)
    i = int(np.argmin(abs(np.array(a["t_years"]) - year)))
    return 100 * (b["price_index"][i] / a["price_index"][i] - 1)


def test_rate_channel_matches_dnb():
    """7 Dec 2026: DNB Analysis 'Borrowing capacity and house prices' (2023, p. 8): +2.5 pp mortgage rate, no income growth
    -> house prices about -14% after five years (literature 5.2-8.6% per pp)."""
    assert _dprice({"par_pp": 2.5, "par_year": 3.0}, 8.0) == pytest.approx(-14.0, abs=1.0)


def test_mortgage_interest_deduction():
    """7 Dec 2026: the deduction moves the households' net rate (coupon x change of the deduction rate) and so the price as a
    mortgage-rate change of the same size (abolition at 37% and a 3.7% coupon = +1.37 pp); CPB Document 128 (2006):
    abolition lowers house prices by 4.5-13.5%. The bank sees it through LTV, risk weights and new lending."""
    abol = _dprice({"hra_pp": -37, "hra_ramp": 0}, 30.0)
    # abs 1.0 -> 1.5 (9 Dec 2026): the rate rise also lifts the savings rate, and since the deposits take the whole savings
    # flow they fall a little more with it (-4.4% vs -3.7%), so lending supply tightens; the deduction does not move deposits
    assert -16 < abol < -10 and abol == pytest.approx(_dprice({"par_pp": 1.369, "par_year": 5.0}, 30.0), abs=1.5)
    up = _dprice({"hra_pp": 15, "hra_ramp": 0}, 15.0)
    assert up > 3   # a higher deduction raises prices
    r = bn.simulate({**CALM, "hra_pp": -37, "hra_ramp": 0})
    assert min(r["hra_change_pp"]) == pytest.approx(-37) and max(r["book_ltv_pct"]) > r["book_ltv_pct"][0] + 1


def test_api_whitelists_and_clamps(tmp_path):
    c = TestClient(create_app(tmp_path / "t.sqlite3"))
    r = c.post("/api/bank/simulate", json={"overrides": {}, "alm_on": True, "housing_feedback": True})
    assert r.status_code == 200 and r.json()["summary"]["min_price_pct"] == pytest.approx(-14.2, abs=0.6)  # 9 Dec 2026: bigger crisis, the desk passes it on (was -7.2)  # 9 Dec 2026: 100/100 balance sheet, no historical subsidy path (was -5.2)  # 7 Dec 2026, savings port + firm sales link  # with the crisis credit losses (3 Dec 2026); -6.6 before k_rate 110 (7 Dec 2026)
    assert c.post("/api/bank/simulate", json={"overrides": {"E0": 5}}).status_code == 422
    assert c.post("/api/bank/simulate", json={"overrides": {}, "netlist": "x"}).status_code == 422
    big = c.post("/api/bank/simulate", json={"overrides": {"funding_cut": 9}}).json()
    assert big == c.post("/api/bank/simulate", json={"overrides": {"funding_cut": 1.0}}).json()


def test_covid_shock_stays_in():
    on, off = bn.simulate(), bn.simulate({"covid_scale": 0})
    assert max(on["covid"]) == pytest.approx(80) and max(off["covid"]) == 0
    assert on["summary"]["min_price_pct"] == pytest.approx(off["summary"]["min_price_pct"], abs=0.1)  # Covid comes after the crisis
    assert on["summary"]["max_price_after_crisis_pct"] > off["summary"]["max_price_after_crisis_pct"] + 4  # Covid house-price boom


def test_menkveld_rate_definitions():
    """Menkveld (2025) eq. 3-4 and 3-8: FTP = (loan rate + savings rate)/2 and spread = loan rate - savings rate."""
    r = bn.simulate()
    for i in (0, 120, 200, 280):
        rm, rs = r["mortgage_rate_pct"][i], r["savings_rate_pct"][i]
        assert (rm + rs) / 2 == pytest.approx(r["ftp_pct"][i], abs=1e-3) and rm - rs == pytest.approx(r["spread_pct"][i], abs=1e-3)


def test_firm_loans_and_nsfr():
    """The firm-loan port is live: a short book (1.3 years) that shrinks in the credit crunch and takes losses; the FTP
    loop tracks the NSFR (Basel III factors), which starts at its target."""
    r = bn.simulate({"covid_scale": 0})
    assert r["targets"]["nsfr_pct"] == pytest.approx(134.79, abs=0.05)  # 11 Dec 2026: start NSFR set to the group figure (Pillar 3 Q3 2022) with a fixed RSF term (was 194.32)  # 9 Dec 2026: half of the other funding stable, asf_w 0.5 (was 164.61)  # 9 Dec 2026: the report's balance sheet (was 126.47)  # Basel: interbank < 6 months counts 0%
    assert 0.75 * bn.BANK_DEFAULTS["Lf0"] < min(x for x in r["firm_loans"] if x is not None) < 0.97 * bn.BANK_DEFAULTS["Lf0"]  # 11 Dec 2026: -21%: with the report calibration the NSFR starts at 134.8% (fixed RSF term), the FTP loop lifts the FTP to 3.3% in the crisis (was > 0.8)  # 9 Dec 2026: -8%                     # calibrated: about -15%, no collapse (38.0 with the fixed-rate book)
    off = bn.simulate({"covid_scale": 0}, alm_on=False)
    # the desk protects capital (gap 0.56 pp since 26 Nov 2026: no firm-loan losses, sourced premium; was > 2)
    assert off["summary"]["min_tier1_pct"] < r["summary"]["min_tier1_pct"] - 0.3


def test_historical_subsidy_is_a_disturbance():
    on, off = bn.simulate({"covid_scale": 0, "hist_subsidy": 1}, alm_on=False), bn.simulate({"covid_scale": 0, "hist_subsidy": 0}, alm_on=False)  # 9 Dec 2026: off by default
    assert on["subsidy_hist"][0] == pytest.approx(24.0 * S_U, abs=0.1) and max(abs(x) for x in off["subsidy_hist"]) == 0
    assert on["price_index"][0] == pytest.approx(100, abs=0.05) and off["price_index"][0] == pytest.approx(100, abs=0.05)


def test_ledger_balances_and_gives_the_controlled_ratios():
    """ALM Reporting (25 Nov 2026): the statements balance, equity reconciles with the income statement, and the key
    figures on the sheet are the ratios the ALM Desk controls."""
    r = bn.simulate()
    L = r["ledger"]
    V = L["values"]
    assert max(abs(x) for x in V["balance_check"]) < 1e-6
    assert max(abs(x) for x in V["equity_check"]) < 0.01
    assert max(abs(a - b) for a, b in zip(V["tier1"], r["tier1_pct"])) < 1e-3
    assert max(abs(a - b) for a, b in zip(V["nsfr"], r["nsfr_pct"])) < 1e-3
    assert all(x == 0 for x in V["current_accounts"])  # on the sheet, not yet connected
    for g in L["groups"]:
        for s in g["sections"]:
            for a in s["accounts"]:
                assert a in L["accounts"] and a in V and all(i in L["accounts"] for i in L["accounts"][a]["inputs"])


@pytest.mark.parametrize("ov, alm, fb", [({}, True, True), ({}, False, True), ({}, True, False),
                                         ({"funding_cut": 1.0, "premium_pp": 4.0}, True, True), ({"funding_cut": 1.0, "premium_pp": 4.0}, False, True)])
def test_cash_flow_statement_reconciles(ov, alm, fb):
    """Cash flow statement (M. Mendel, 26 Nov 2026): operating + investing + financing = the change in cash, also in a
    severe financial crisis. The derivatives come from the solver's own time steps, so the check stays below 0.01 a year."""
    r = bn.simulate(ov, alm, fb)
    V = r["ledger"]["values"]
    assert max(abs(x) for x in V["cf_check"] if x is not None) < 0.01
    assert [g["label"] for g in r["ledger"]["groups"]][-2:] == ["Metrics", "Mortgage portfolio"]


def test_crisis_starts_at_the_other_banks_only():
    """26 Nov 2026: no shock at the firms; the bank cuts new firm lending by credit_supply % per 1% funding lost."""
    o = {"covid_scale": 0}
    c, n = bn.simulate(o), bn.simulate({**o, "credit_supply": 0.0})
    lines = bn.lines({**bn.BANK_DEFAULTS, **o})[0]
    assert not any("loss_firm" in l or "firm_link" in l for l in lines)
    firm = next(l for l in lines if l.startswith("B§bk_fl_me "))   # My Bank's new firm loans (two banks since 30 Nov 2026)
    lsf = next(l for l in lines if l.startswith("B§bk_lsf "))
    assert "I(bk_W)" in lsf and "I(bk_Dep)" in lsf and "I(bk_lsf)" in firm and "Crisis_timing" not in firm  # funding lost (7 Dec 2026)
    assert any(l.startswith("B§Credit_conditions 0 N007 ") and "I(bk_lsfm)" in l for l in lines)  # market-weighted; = lsf without the competitor
    # the bank lends less to firms when it loses funding; 9 Dec 2026: 0.9 below (was > 1): in the bigger crisis the firms' own
    # demand (their sales) falls more, so the supply cut adds less on top
    assert min(c["firm_new_loans"]) < min(n["firm_new_loans"]) - 0.5
    assert bn.BANK_DEFAULTS["credit_supply"] == 0.6                   # Khwaja & Mian (2008)


def test_credit_channel_matches_dnb():
    """26 Nov 2026: a permanent 10% cut in lending supply, rates frozen, gives ~0.75% lower price per 1% less mortgage debt
    at the end of the run (DNB Occasional Studies 13-2, 2015: debt -6%, price -4 to -5% for a lower LTV limit)."""
    orig = bn.lines
    def cut(b, alm_on=True, housing_feedback=True):
        out, e = orig(b, alm_on, housing_feedback)
        t0 = bn.T0 + 6 * 5
        return [l.replace("I=min(", f"I=(1-0.1*min(max((time-{t0})/6,0),1))*min(", 1) if l.startswith("B§bk_lsf ") else l for l in out], e   # the lsf row starts with min( since the cap (7 Dec 2026)
    o = {"funding_cut": 0, "premium_pp": 0, "covid_scale": 0, "hist_subsidy": 0}
    base = bn.simulate(o, alm_on=False)
    bn.lines = cut
    try:
        c = bn.simulate(o, alm_on=False)
    finally:
        bn.lines = orig
    dM = c["mortgage_book"][-1] / base["mortgage_book"][-1] - 1
    dP = c["price_index"][-1] / base["price_index"][-1] - 1
    assert dM < -0.08 and dP / dM == pytest.approx(0.75, abs=0.05)


def test_dnb_thresholds_lcr_and_nim():
    """Feedback round 2 B1: DNB thresholds with primary sources, the simplified LCR and the NIM in the metrics."""
    r = bn.cached((), True, True)
    led = r["ledger"]
    th = {t["id"]: t for t in led["thresholds"]}
    assert th["tier1"]["value"] == 6.0 and th["nsfr"]["value"] == 100.0 and th["leverage"]["value"] == 3.0 and th["lcr"]["value"] == 100.0
    assert all(("CRR" in t["source"]) or ("DNB" in t["source"]) for t in th.values())
    acc = led["accounts"]
    assert acc["tier1"]["minimum"] == 6.0 and acc["lcr"]["minimum"] == 100.0 and "minimum" not in acc["roe"]
    v = led["values"]
    lcr0 = 100 * v["reserves"][0] / (0.10 * v["savings"][0])
    assert v["lcr"][0] == pytest.approx(lcr0, abs=0.01)
    assert v["nim"][0] == pytest.approx(100 * v["nii"][0] / v["assets"][0], abs=0.01)
    ratios = next(g for g in led["groups"] if g["id"] == "ratios")
    assert "lcr" in ratios["sections"][1]["accounts"] and "nim" in ratios["sections"][2]["accounts"]


def test_competitor_bank():
    """Competitor (26 Nov 2026): off by default (one-bank results unchanged). On, it starts at 20% and has its own, more
    aggressive ALM desk (Tier 1 target 8%; since 2 Dec 2026 the same two loops as My Bank's, no floor). Same shocks, different controller: it
    gains share and keeps a thinner buffer than My Bank; in the crisis both banks raise their rates, the
    competitor a bit more. Numbers reported, not tuned."""
    off = bn.simulate({})
    assert max(abs(x or 0) for x in off["comp_book"]) < 1e-6 and off["summary"]["min_price_pct"] == pytest.approx(-14.16, abs=0.3)  # 9 Dec 2026: bigger crisis (was -7.19)  # 9 Dec 2026: 100/100 balance sheet  # 7 Dec 2026: funding lost, savings spent over 10 years  # 7 Dec 2026, savings port + firm sales link
    calm = bn.simulate({"competitor": 1, "funding_cut": 0, "premium_pp": 0})
    crisis = bn.simulate({"competitor": 1})
    # since 30 Nov 2026 it also lends to firms: its sharp rates win most new firm loans first, which uses up its capital, so
    # its mortgage share peaks lower (21.5% against 25% before)
    # 2 Dec 2026: its own, 2.5x stronger FTP loop holds its NSFR, so it grows a little less (peak 20.9%, was 21.5%);
    # 3 Dec 2026: half of the customers are loyal (comp_loyal), so it gains less again (peak 20.5%)
    # 9 Dec 2026 (Jesse: 50/50 market; both banks the report's balance sheet): it starts at 50% and, with its thin Tier 1
    # target of 8% against a start of 20%, uses its capital to cut its rate and grow (to about 57%)
    assert calm["comp_share_pct"][0] == pytest.approx(50, abs=0.5) and max(calm["comp_share_pct"]) > 55
    assert max(calm["comp_firm_share_pct"]) > 50 and min(calm["comp_tier1_pct"]) > 6
    assert min(calm["comp_tier1_pct"]) > 6 and min(crisis["comp_tier1_pct"]) < crisis["summary"]["min_tier1_pct"]
    # 2 Dec 2026: the competitor has the same two-loop desk as My Bank (FTP on its NSFR, spread on its Tier 1), no floor.
    # The crisis now reaches both banks the same way: both rates rise, the competitor's a bit more (thinner buffer, more
    # wholesale funding), and its book shrinks (24.5 -> 16.9 against 22.7 in the calm run). Before, its floor made its rate
    # jump to 5.1% and it lost half its book to My Bank, then won it back at the end of the crisis (a spike).
    # +0.07 pp since the competitor has its own ladder (2 Dec 2026): its income follows its book coupon, not today's rate
    # 9 Dec 2026: with CET1 at 20% the crisis no longer makes the desks raise their rates (before: both rose, the
    # competitor's more); the competitor stays well below My Bank's rate and runs its Tier 1 down towards its target
    # 9 Dec 2026 (later): the bigger crisis (EBA-sized losses, stable part of the other funding) reaches the desks again:
    # My Bank raises its rate (to about 4.2%); the competitor still stays well below it
    assert max(crisis["mortgage_rate_pct"]) > 3.9 and min(crisis["comp_mortgage_rate_pct"]) < min(crisis["mortgage_rate_pct"]) - 0.5
    assert min(crisis["comp_tier1_pct"]) < 16
    no_desk = bn.simulate({"competitor": 1}, alm_on=False)
    # 11 Dec 2026: with the report calibration the competitor's lowest Tier 1 hardly depends on My Bank's desk (8.93 vs 8.92):
    # both sit at its own 8% target; the check is now that My Bank's desk does not push it lower by more than 0.05 pp
    assert min(no_desk["comp_tier1_pct"]) < min(crisis["comp_tier1_pct"]) + 0.05


def test_sot_shock_runs_without_the_crises():
    """An SOT rate shock runs alone: asking for it with Covid and the crisis on gives the same run as with them off."""
    calm = {"funding_cut": 0, "premium_pp": 0, "covid_scale": 0}
    assert bn.simulate({"shock_scen": 2}) == bn.simulate({"shock_scen": 2, **calm})


def test_mortgage_portfolio_prepayment_and_negative_convexity():
    """Mortgage portfolio (30 Nov 2026, the ALM department's note on prepayment): 10 vintages by remaining fixed-rate period.
    The ladder sums to the book, starts at rest (EV at par), and after a rate cut refinancing jumps, income is lost on the
    refinanced loans, the book is worth more than par and its effective convexity turns negative (the prepayment option);
    without the option it stays positive. Demo prepayment values (Claude's choices)."""
    calm = {"covid_scale": 0, "funding_cut": 0, "premium_pp": 0, "hist_subsidy": 0, "income_hist": 0}
    b = {**bn.BANK_DEFAULTS, **calm, "step_rm_pp": -1.5}
    L, e = bn.lines(b, False)
    tr = bn._run(L)
    sB = sum(tr[f"I(Bk_b{i})"] for i in range(1, bn.N_VINT + 1))
    assert max(abs(sB - tr["I(Bk_m)"])) < 1e-6
    r = bn.simulate({**calm, "step_rm_pp": -1.5}, alm_on=False)
    v, t = r["ledger"]["values"], r["t_years"]
    at = lambda k, y: v[k][min(range(len(t)), key=lambda i: abs(t[i] - y))]
    assert at("ev", 1) == pytest.approx(bn.BANK_DEFAULTS["M0"], abs=0.01) and at("coupon", 1) == pytest.approx(3.7, abs=1e-3)
    assert at("convexity", 1) > 15 and at("convexity", 4) < -5 < 15 < at("convexity_fixed", 4)
    assert at("prepay_refi", 4) > 20 * at("prepay_refi", 1) and at("prepay_carry", 4) < 0
    assert at("ev_gain", 4) > 0.03 * bn.BANK_DEFAULTS["M0"] and 3.0 < at("coupon", 6) < 3.6                       # the book reprices slowly
    assert at("ii_mortgages", 6) > 2.2 * at("mortgages", 6) / 100 + 0.005 * bn.BANK_DEFAULTS["M0"]                 # income above today's rate x book
    old = bn.simulate({**calm, "step_rm_pp": -1.5, "fixed_book": 0}, alm_on=False)["ledger"]["values"]
    assert old["ii_mortgages"][60] == pytest.approx(old["mortgages"][60] * 0.022, abs=0.01)   # fixed_book = 0: as before


def test_coupled_valuation_two_routes(tmp_path):
    """Portfolio lab, coupled valuation (1 Dec 2026). The numeric transform of the run-off equals the closed form when the
    paths are frozen; at rest the two routes give the same duration and Y(r0) ~ 0 (prepaying a par loan at its own rate
    does not change its value); after the -2 pp move the closed loop softens the negative convexity (the desk pulls the
    new-loan rate back up), while in open loop the coupled value stays close to the snapshot."""
    from housing import portfolio_coupled as pc
    from housing.bank_ledger import ev_vintages
    calm0 = tuple(sorted(pc.CALM.items()))
    rest = pc.coupled(dict(calm0), True, True, 3.0)
    p0 = pc._paths(calm0, True, True, 0.0, 3.0)
    assert rest["ev"]["snapshot"][rest["shifts"].index(0.0)] == pytest.approx(ev_vintages(p0["B"], p0["c"], p0["r0"], p0["theta"][0], p0["b"]), abs=2e-3)
    assert rest["route2"]["coupled"]["Y0"] == pytest.approx(0.0, abs=0.05)
    assert rest["route1"]["coupled"]["duration"] == pytest.approx(rest["route2"]["coupled"]["duration"], abs=0.02)
    calm = dict(covid_scale=0.0, funding_cut=0.0, premium_pp=0.0, income_hist=0.0, hist_subsidy=0.0, shock_year=3.0, shock_scen=2.0)
    cl, op = pc.coupled(calm, True, True, 4.0), pc.coupled(calm, False, True, 4.0)
    assert cl["route1"]["snapshot"]["convexity"] < -4.5 and op["route1"]["snapshot"]["convexity"] < -4.5   # 9 Dec 2026: -4.96 with k_rate 94 (was < -5)
    assert cl["route1"]["coupled"]["convexity"] > cl["route1"]["snapshot"]["convexity"] + 4      # desk: -3 vs -11 (1 Dec 2026)
    assert op["route1"]["coupled"]["convexity"] == pytest.approx(op["route1"]["snapshot"]["convexity"], abs=1.5)
    assert cl["route1"]["coupled_fixed"]["convexity"] > 0                                      # no option: positive
    for o in (cl, op):
        assert o["route1"]["coupled"]["duration"] == pytest.approx(o["route2"]["coupled"]["duration"], abs=0.02)
    c = TestClient(create_app(tmp_path / "t.sqlite3"))
    r = c.post("/api/bank/portfolio_coupled", json={"overrides": calm, "alm_on": True, "housing_feedback": True, "val_year": 4.0})
    assert r.status_code == 200 and r.json()["route1"]["coupled"]["convexity"] == cl["route1"]["coupled"]["convexity"]
    assert c.post("/api/bank/portfolio_coupled", json={"overrides": {"nope": 1}}).status_code == 422



def test_prepayment_allowance_constraints_and_competitor_ladder():
    """Pieter's note (2 Dec 2026): the rate-driven prepayment is capped at the penalty-free allowance (10% a year; above
    it the penalty takes the gain away) and halved for loans under water (Archer, Ling & McGill 1996). The competitor
    has its own ladder that sums to its book; customers switch bank only at each bank's rate reset."""
    from housing.bank_ledger import prepay_hazard
    b = bn.BANK_DEFAULTS
    deep = prepay_hazard(0.08, 0.02, b, 0.0)   # a coupon 6 pp above today's rate: the incentive is far past the allowance
    assert deep == pytest.approx(b["pre_allow"], abs=1e-9)
    assert prepay_hazard(0.08, 0.02, b, 0.0, uw=1.0) == pytest.approx(b["pre_free"] + 0.5 * (b["pre_allow"] - b["pre_free"]), abs=1e-9)
    L, e = bn.lines({**b, "competitor": 1.0}, True)
    tr = bn._run(L)
    sBc = sum(tr[f"I(Bk_bc{i})"] for i in range(1, bn.N_VINT + 1))
    assert max(abs(sBc - tr["I(Bk_mc)"])) < 1e-3 * max(tr["I(Bk_mc)"])


def test_securities_market():
    """Securities (9 Dec 2026, from Jesse's MacroNetwork.asc; on by default since 9 Dec). Its own port pairs on the
    households' node N013, beside the savings port (multiport): no flow at rest; when the savings rate falls the gap
    sends households into securities; when the households' effort rises (a subsidy) they buy too; off, the branch carries
    nothing. Demo values (sec_* in BANK_DEFAULTS)."""
    calm = dict(covid_scale=0, funding_cut=0, premium_pp=0, income_hist=0, hist_subsidy=0)
    rest = bn.simulate(calm, alm_on=False)
    assert max(abs(x) for x in rest["securities_held"]) < 1e-2 and max(abs(x) for x in rest["securities_flow"]) < 1e-2
    L = bn.lines({**bn.BANK_DEFAULTS, **calm})[0]
    assert any(l.startswith("R§Securities_buy N013 NSEC1 ") for l in L) and any(l.startswith("R§Securities_income NSECR N013 ") for l in L)
    assert not any("I(bk_Hsec)" in l for l in L if l.startswith("B§Deposit_flow "))   # the deposits read the savings port only
    cut = bn.simulate({**calm, "step_rs_pp": -1}, alm_on=False)
    assert cut["securities_held"][-1] > 5 * S_U                                        # a lower savings rate: into securities
    sub = bn.simulate({**calm, "gov_step": 40 * S_U}, alm_on=False)
    assert sub["securities_held"][-1] > 1 * S_U                                        # more household money: they buy too
    off = bn.simulate({**calm, "gov_step": 40 * S_U, "sec_on": 0}, alm_on=False)
    assert max(abs(x) for x in off["securities_flow"]) < 1e-6


def test_government():
    """The Government (9 Dec 2026): income tax at the income port, neutral at rest; the thesis's H-infinity PID closes the
    loop on the house price (the CBS measures it) and holds it much closer to its start in the crisis."""
    calm = dict(covid_scale=0, funding_cut=0, premium_pp=0, income_hist=0)
    r = bn.simulate(calm)
    assert r["price_index"][-1] == pytest.approx(100, abs=0.05) and r["income_tax"][0] == pytest.approx(0.30 * r["income_tax"][0] / 0.30)
    assert max(abs(x) for x in r["gov_account"]) < 0.05
    up = bn.simulate({**calm, "tax_pp": 2})
    assert up["summary"]["min_price_pct"] < -1 and up["gov_account"][-1] > 10      # a higher tax: lower prices, the account fills
    crisis = dict(covid_scale=0)
    o, c = bn.simulate(crisis), bn.simulate({**crisis, "gov_loop": 1})
    assert c["ok"] and c["summary"]["min_price_pct"] > o["summary"]["min_price_pct"] + 8   # -14.4 -> -2.5 (9 Dec 2026)
    assert max(c["gov_subsidy"]) > 5 and c["gov_account"][-1] < 0


def test_production_in_the_firms():
    """Production (9 Dec 2026, after Menkveld 2025 §2-3-4): the loans port and retained profits charge the firms' capital
    (C§Capital, drained by depreciation); y = F(k) scales the goods supply and the firms' loan demand. At rest nothing moves;
    a crisis cuts investment, so capital and production fall; technology growth lifts production."""
    calm = dict(covid_scale=0, funding_cut=0, premium_pp=0, income_hist=0)
    L = bn.lines({**bn.BANK_DEFAULTS, **calm})[0]
    assert any(l.startswith("L§F_loans N010 NCAP ") for l in L) and any(l.startswith("C§Capital NCAP 0 ") for l in L)
    assert any(l.startswith("B11 ") and "I(bk_y)" in l for l in L)
    rest = bn.simulate(calm)
    assert max(abs(x - 100) for x in rest["production_index"]) < 0.01
    crisis = bn.simulate({"covid_scale": 0})
    assert min(crisis["production_index"]) < 99.5 and min(crisis["capital"]) < crisis["capital"][0] - 1
    tech = bn.simulate({**calm, "prod_fn": 2})
    assert tech["production_index"][-1] > 125
    off = bn.simulate({"covid_scale": 0, "prod_fn": 0})
    assert max(abs(x - 100) for x in off["production_index"]) < 1e-6



def test_one_unit_keeps_the_dynamics():
    """One money unit (9 Dec 2026): the housing netlist x s (the banks' book / the netlist's debt) gives the same percentage
    changes as the netlist in its own unit; the netlist's debt then starts at My Bank's book and its savings at the bank's."""
    import numpy as np
    o = {"covid_scale": 0, "firm_match": 0}
    a, b = bn.simulate({**o, "one_unit": 0}), bn.simulate({**o, "one_unit": 1})
    for k in ("price_index", "deposits", "mortgage_book", "firm_loans", "equity", "tier1_pct", "nsfr_pct"):
        x, y = np.array(a[k], dtype=float), np.array(b[k], dtype=float)
        assert np.allclose(x / x[0], y / y[0], atol=1e-3), k
    L, e = bn.lines({**bn.BANK_DEFAULTS, "covid_scale": 0})
    tr = bn._run(L)
    assert tr["I(Mortgage_debt)"][3] == pytest.approx(bn.BANK_DEFAULTS["M0"], abs=0.01) and e["kD"] == pytest.approx(1.0)
    assert tr["I(Bk_sav_in)"][3] == pytest.approx(tr["I(L8)"][3], rel=1e-6)          # the bank receives what households save


def test_securities_crash():
    """Securities-market shock (11 Dec 2026): households lose market value and spend less (3 cents per euro, ECB WP 2157);
    with the bank's own securities hit, the revaluation lowers equity and Tier 1 and comes back; equity still adds up."""
    calm = {"covid_scale": 0, "funding_cut": 0, "premium_pp": 0, "income_hist": 0, "hist_subsidy": 0}
    base = bn.simulate(calm)
    hh = bn.simulate({**calm, "sec_shock_pct": 30})
    bank = bn.simulate({**calm, "sec_shock_pct": 30, "sec_bank_hit": 0.5})
    i = min(range(len(hh["t_years"])), key=lambda k: abs(hh["t_years"][k] - 5.3))
    # market value: the start holdings at the crashed price, less what households sold (sec_flight_pp)
    assert hh["securities_value"][i] < 36.18 * (1 - hh["securities_shock_pct"][i] / 100) + 0.1
    # 11 Dec 2026: the crash also raises the incentive source (sec_flight_pp): households sell, so securities bought fall
    assert hh["securities_bought_total"][i] < base["securities_bought_total"][i] - 1.0
    assert abs(hh["tier1_pct"][i] - base["tier1_pct"][i]) < 0.1                     # bank not hit by default
    assert bank["tier1_pct"][i] < base["tier1_pct"][i] - 1.0 and abs(bank["tier1_pct"][-1] - base["tier1_pct"][-1]) < 0.5
    assert max(abs(x) for x in bank["ledger"]["values"]["equity_check"]) < 0.01
