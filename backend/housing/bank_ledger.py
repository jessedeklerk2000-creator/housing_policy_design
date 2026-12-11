"""Financial statements of the bank (ALM Reporting), built from the bank netlist's traces (25 Nov 2026).

Structure after Q. Emanuels' DynaBI statement ledger (groups -> sections -> accounts; every account has a label,
formula, inputs, unit, source and note) and Menkveld (2025) Fig. 2-2/2-3: ALM Reporting turns the bank's balance sheet
and income statement into the metrics the ALM Desk steers on. Nothing here feeds back into the model: the
netlist is solved by ngspice, this layer only reports it. Values are in model units (mortgage book = 100 at the start);
income-statement lines are flows per year.
"""
from __future__ import annotations

import numpy as np

BASEL_NSF = "Basel III NSFR (BCBS, NSF30)"
BASEL_CRE = "Basel CRE20.43 (unrated corporates)"
DNB_RW = "DNB minimum mortgage risk weight, Art. 458 CRR (EBA-Op-2020-03 par. 10-11)"
MENKVELD = "Menkveld (2025)"
NETLIST = "Bank netlist (ngspice)"
# Regulatory thresholds that DNB (the supervisor) sends to the ALCO (M. Mendel, 26 Nov 2026, feedback round 2 B1). Primary
# sources only; the ledger reports against them, the ALM Desk does not use them (yet).
CRR = "Regulation (EU) No 575/2013 (CRR)"
THRESHOLDS = [
    dict(id="tier1", label="Tier 1 minimum", value=6.0, unit="%", source=CRR + " Art. 92(1)(b)"),
    dict(id="nsfr", label="NSFR minimum", value=100.0, unit="%", source=CRR + " Art. 428b(1); " + BASEL_NSF),
    dict(id="leverage", label="Leverage minimum", value=3.0, unit="%", source=CRR + " Art. 92(1)(d)"),
    dict(id="lcr", label="LCR minimum", value=100.0, unit="%", source=CRR + " Art. 412(1); Delegated Regulation (EU) 2015/61 Art. 4(1)"),
    dict(id="rw_mortgages", label="Mortgage risk-weight floor", value=None, unit="%", text="12% up to 55% LTV, 45% above", source=DNB_RW),
]
MIN = {t["id"]: t["value"] for t in THRESHOLDS if t["value"] is not None}


N_VINT = 10   # vintages of the mortgage portfolio (one per year of a 10-year fixed-rate period)
DEMO = "Demo values (Claude's choice, not sourced)"


CASHY = "A large Dutch bank, Interim Report 2026 (H1), note 1: interest on cash, banks, securities and other = 2.19% of the bucket, 0.877 × the market rate"

def prepay_hazard(c, r, b: dict, theta, uw=0.0, free=None):
    """Prepayment rate (1/yr) of a vintage with coupon c when new loans cost r. The netlist rows use the same formula:
    free allowance used + movers who do not port + the rate incentive, capped at the penalty-free allowance (pre_allow)
    and halved for the share of loans under water uw (constrained households; see BANK_DEFAULTS)."""
    x = (np.asarray(c) - np.asarray(r) - b["pre_theta"]) / b["pre_w"]
    f = b["pre_free"] if free is None else np.asarray(free)   # the part from savings (I(Bk_psav) in the netlist)
    inc = np.minimum(np.maximum(b.get("pre_allow", 1.0) - f, 0), b["pre_beta"] * b["pre_w"] * np.logaddexp(0, x))
    return f + theta * (1 - b["pre_port"]) + (1 - b.get("pre_con", 0.0) * np.asarray(uw)) * inc


def ev_vintages(B, c, r, theta, b: dict, dr: float = 0.0, option: bool = True, uw=0.0, free=None):
    """Economic value of the vintages = the Laplace transform of their cash flows at s = r (flat rate, continuous time).
    Vintage i (B_i, coupon c_i, tau_i years to reset) pays (c_i + k_i) B_i e^(-k_i t) until tau_i and the rest at par then:
        EV_i(s) = B_i [ (c_i + k_i) / (s + k_i) (1 - e^(-(s + k_i) tau_i)) + e^(-(s + k_i) tau_i) ],  s = r + dr.
    The shift dr moves the discount rate and the new-loan rate together; with option=False prepayment does not react."""
    tau = (N_VINT - np.arange(N_VINT) - 0.5) * b["T_fix"] / N_VINT
    rr = r + dr
    k = 1 / b["T_amort"] + prepay_hazard(c, rr if option else r, b, theta, uw, free)
    x = np.exp(-(rr + k) * tau)
    return np.sum(B * ((c + k) / (rr + k) * (1 - x) + x), axis=-1)


def ev_risk(B, c, r, theta, b: dict, h: float = 5e-4, uw=0.0, free=None):
    """EV, effective duration and convexity (with the prepayment option), and the convexity without it (years, years^2)."""
    out = []
    for opt in (True, False):
        e0, ep, em = (ev_vintages(B, c, r, theta, b, d, opt, uw, free) for d in (0.0, h, -h))
        out.append((e0, -(ep - em) / (2 * h * e0), (ep + em - 2 * e0) / (h * h * e0)))
    (ev, dur, cvx), (_, _, cvx_fixed) = out
    return ev, dur, cvx, cvx_fixed


def ledger(tr: dict, b: dict, e: dict, grid_years: np.ndarray, sim_years: np.ndarray, valid: np.ndarray) -> dict:
    """Statements on the output grid. tr: raw traces, b: parameters, e: equilibrium values."""
    T = lambda k: np.interp(grid_years, sim_years, np.nan_to_num(np.asarray(tr[k], dtype=float)))
    M, Lf, Dep, W, E, cash = T("I(Bk_m)"), T("I(Bk_lf)"), T("I(Bk_dep)"), T("I(Bk_w)"), T("I(Bk_e)"), T("I(Bk_cash)")
    rm, rs, prem, uw, shape = T("I(Bk_rm)"), T("I(Bk_rs)"), T("I(Bk_prem)"), T("I(Bk_uw)"), T("I(Bk_shape)")
    rw_m, rwa, ltv = T("I(Bk_rw_m)"), T("I(Bk_rwa)"), T("I(Bk_ltv)")
    rmk = T("I(Bk_rmk)") if "I(Bk_rmk)" in tr else 0 * rm + b["r_mkt"]   # market rate, with a rate shock if one is set
    gap = b["gap_penalty_pp"] / 100
    zero = 0 * M
    v: dict[str, np.ndarray] = {}
    defs: dict[str, dict] = {}

    def acc(key, label, formula, value, inputs=(), unit="model units", source=NETLIST, note="", sign=1):
        defs[key] = dict(id=key, label=label, formula=formula, inputs=list(inputs), unit=unit, source=source, note=note, sign=sign)
        if key in MIN:
            defs[key]["minimum"] = MIN[key]  # DNB threshold: a line in the plot, the value red below it
        v[key] = np.asarray(value, dtype=float)

    # Balance sheet: assets
    acc("reserves", "Cash and central-bank reserves", "max(cash, 0)", np.maximum(cash, 0), note="Cash is the balancing item: savings + other banks + equity − mortgages − firm loans.")
    acc("mortgages", "Mortgages (long)", "Mortgage book of the netlist (B§Mortgage_Debt)", M, source=NETLIST + ": households' mortgage port")
    acc("firm_loans", "Loans to firms (short)", "Firm book: idt(new firm loans − repayments)", Lf, source=NETLIST + ": firms' loan port")
    acc("assets", "Total assets", "reserves + mortgages + loans to firms", v["reserves"] + M + Lf, ["reserves", "mortgages", "firm_loans"])
    # Balance sheet: liabilities and equity
    acc("current_accounts", "Current accounts (no interest)", "not connected yet", zero, source=NETLIST,
        note="No port in the housing netlist yet, so 0 here.")
    acc("savings", "Savings deposits", "idt(deposit inflow): deposits follow the savings rate", Dep, source=NETLIST + ": households' savings port")
    acc("interbank", "Deposits of other banks", "W0 × (1 − funding cut × crisis shape)", W, source="Crisis disturbance (other banks)")
    acc("cb_borrowing", "Central-bank borrowing", "max(−cash, 0): a funding gap", np.maximum(-cash, 0))
    acc("liabilities", "Total liabilities", "current accounts + savings + other banks + central bank",
        v["current_accounts"] + Dep + W + v["cb_borrowing"], ["current_accounts", "savings", "interbank", "cb_borrowing"])
    acc("equity", "Equity", "opening equity + retained profit + revaluation of securities", E, ["equity_open", "retained_cum", "reval"])
    acc("liab_equity", "Total liabilities and equity", "total liabilities + equity", v["liabilities"] + E, ["liabilities", "equity"])
    acc("balance_check", "Balance check", "total assets − total liabilities and equity", v["assets"] - v["liab_equity"], ["assets", "liab_equity"],
        note="Zero at every point in time.", sign=1)

    # Income statement (per year)
    py = "model units / year"
    rmb = T("I(Bk_rmb)") if "I(Bk_rmb)" in tr else rm
    fixed = b.get("fixed_book", 0) > 0
    acc("ii_mortgages", "Interest on mortgages", "average coupon of the book × mortgages" if fixed else "loan rate × mortgages", rmb * M, ["mortgages"] + (["coupon"] if fixed else []), py, NETLIST)
    acc("ii_firms", "Interest on loans to firms", "firm-loan rate × loans to firms", (T("I(Bk_rf)") if "I(Bk_rf)" in tr else rm) * Lf, ["firm_loans"], py, "firm-loan rate priced at the 10-year point")
    acc("ii_reserves", "Interest on cash and other assets", f"{b.get('cash_yield', 1):.3f} × market rate × cash and other assets", b.get("cash_yield", 1.0) * rmk * v["reserves"], ["reserves"], py, CASHY)
    acc("interest_income", "Interest income", "sum of the above", v["ii_mortgages"] + v["ii_firms"] + v["ii_reserves"], ["ii_mortgages", "ii_firms", "ii_reserves"], py)
    acc("ie_savings", "Interest on savings", "savings rate × savings deposits", rs * Dep, ["savings"], py, NETLIST)
    acc("ie_interbank", "Interest to other banks", "(market rate + premium) × deposits of other banks", (rmk + prem) * W, ["interbank"], py)
    acc("ie_cb", "Interest to the central bank", "(market rate + 1 pp marginal lending facility) × central-bank borrowing", (rmk + gap) * v["cb_borrowing"], ["cb_borrowing"], py, "ECB corridor: marginal lending facility = MRO rate + 1 pp (ECB press release 8 Oct 2008)")
    acc("interest_expense", "Interest expense", "sum of the above", v["ie_savings"] + v["ie_interbank"] + v["ie_cb"], ["ie_savings", "ie_interbank", "ie_cb"], py)
    acc("nii", "Net interest income", "interest income − interest expense", v["interest_income"] - v["interest_expense"], ["interest_income", "interest_expense"], py, NETLIST)
    acc("imp_mortgages", "Impairments on mortgages", "loss rate × underwater share × mortgages", b["loss_uw"] * uw * M, ["mortgages"], py)
    acc("imp_firms", "Impairments on loans to firms", "expected loss rate × loans to firms", e.get("lf_loss", 0.0) * Lf, ["firm_loans"], py,
        "A large Dutch bank, Interim Report 2026 (H1), p. 23: through the cycle ~20 bp of all loans; the part not on mortgages")
    # crisis credit losses on all loans (3 Dec 2026, sourced; see loss_crisis in bank_netlist.BANK_DEFAULTS)
    acc("imp_crisis", "Credit losses in the crisis", "27 bp × crisis intensity × (mortgages + loans to firms)", (b.get("loss_crisis", 0) if (b.get("funding_cut", 0) > 0 or b.get("premium_pp", 0) > 0) else 0.0) * shape * (M + Lf), ["mortgages", "firm_loans"], py,
        note="Bad-debt costs of a large Dutch bank: 48 bp of lending in 2009 against a long-term average of 21 bp (2009 annual results).")
    acc("impairments", "Impairments", "sum of the above", v["imp_mortgages"] + v["imp_firms"] + v["imp_crisis"], ["imp_mortgages", "imp_firms", "imp_crisis"], py)
    # 9 Dec 2026: other income, operating expenses and tax (a large Dutch bank, Interim Report 2026, p. 6)
    REP = "A large Dutch bank, Interim Report 2026 (H1), p. 6"
    acc("other_income", "Other income (fees, commissions, other results)", "held at the report's level", zero + b["other_income"], [], py, REP,
        note="Net fee and commission income + other results, half-year × 2, as a share of total assets.")
    acc("total_income", "Total income", "net interest income + other income", v["nii"] + v["other_income"], ["nii", "other_income"], py)
    acc("opex", "Operating expenses", f"cost/income {100 * b['cost_income']:.1f}% × total income", b["cost_income"] * v["total_income"], ["total_income"], py, REP)
    acc("pretax", "Profit before tax", "total income − operating expenses − impairments", v["total_income"] - v["opex"] - v["impairments"], ["total_income", "opex", "impairments"], py)
    acc("tax", "Income tax", f"{100 * b['tax_rate']:.1f}% × profit before tax", b["tax_rate"] * v["pretax"], ["pretax"], py, REP + " (effective rate: tax ÷ profit before tax)")
    acc("net_profit", "Net profit", "profit before tax − income tax", v["pretax"] - v["tax"], ["pretax", "tax"], py)
    acc("dividend", "Dividend", f"payout {100 * b['payout']:.1f}% × net profit" if b.get("payout", -1) >= 0 else "payout in proportion to equity (equity at rest at the start)",
        b["payout"] * v["net_profit"] if b.get("payout", -1) >= 0 else e["pay0"] * E / b["E0"], ["net_profit"] if b.get("payout", -1) >= 0 else ["equity"], py,
        "A large Dutch bank, Interim Report 2026 (H1): payments on Rabobank Certificates and Capital Securities 293m of net profit 2,694m" if b.get("payout", -1) >= 0 else NETLIST)
    acc("retained", "Retained profit", "net profit − dividend", v["net_profit"] - v["dividend"], ["net_profit", "dividend"], py)

    # Equity statement (cumulative since the start)
    dt = np.diff(grid_years, prepend=grid_years[0])
    cum = lambda x: np.cumsum(np.r_[0, (x[1:] + x[:-1]) / 2 * dt[1:]])
    acc("equity_open", "Opening equity", "equity at the start", zero + b["E0"])
    acc("profit_cum", "Net profit since the start", "∫ net profit dt", cum(v["net_profit"]), ["net_profit"])
    acc("dividend_cum", "Dividends since the start", "∫ dividend dt", cum(v["dividend"]), ["dividend"])
    acc("retained_cum", "Retained profit since the start", "net profit − dividends since the start", v["profit_cum"] - v["dividend_cum"], ["profit_cum", "dividend_cum"])
    acc("reval", "Revaluation of securities (OCI)", "− share hit × own securities × price fall", T("I(Bk_reval)") if "I(Bk_reval)" in tr else zero, [], source="A large Dutch bank, Interim Report 2026 (H1): securities 39.2 bn",
        note="Securities-market shock: the unrealised loss on the bank's own securities, through equity; it comes back as prices recover.")
    acc("equity_check", "Equity check", "opening equity + retained profit + revaluation − equity on the balance sheet", b["E0"] + v["retained_cum"] + v["reval"] - E, ["equity_open", "retained_cum", "reval", "equity"],
        note="Zero up to the accuracy of the time grid.")

    # Metrics (Menkveld Fig. 2-2: ratios derived from the statements; "Metrics" after M. Mendel, 26 Nov 2026)
    pct = "%"
    acc("rw_mortgages", "Risk weight of mortgages", "12% up to 55% of the home's value, 45% above, averaged over the loans", 100 * rw_m, unit=pct, source=DNB_RW,
        note=f"Book loan-to-value now {100 * ltv[0]:.0f}% at the start.")
    acc("rwa", "Risk-weighted assets", f"risk weight × mortgages + {100 * b['rw_firm']:.0f}% × loans to firms", rwa, ["rw_mortgages", "mortgages", "firm_loans"], source=DNB_RW + "; " + BASEL_CRE)
    acc("tier1", "Tier 1 capital ratio (CET1)", f"{100 * b['cet1_share']:.1f}% of equity (CET1 capital) ÷ risk-weighted assets", 100 * b["cet1_share"] * E / rwa, ["equity", "rwa"], pct, "Basel minimum 6%")
    acc("asf", "Available stable funding", f"90% × savings + 90% × current accounts + 100% × equity + {100 * b['asf_w']:.0f}% × other funding (long-term part)",
        b["asf_dep"] * Dep + E + b["asf_w"] * W, ["savings", "current_accounts", "equity", "interbank"], source=BASEL_NSF + " 30.10, 30.12, 30.14")
    acc("rsf", "Required stable funding", f"65% × mortgages + 50% × loans to firms + {e.get('rsf_x', 0.0):.2f} for what the model leaves out (derivatives, other assets, corporate deposits)", b["rsf_m"] * M + b["rsf_f"] * Lf + e.get("rsf_x", 0.0), ["mortgages", "firm_loans"], source=BASEL_NSF + " 30.25, 30.29, 30.30",
        note="The fixed term sets the start NSFR to 134.79%, the group's latest published figure found (Pillar 3 report Q3 2022); the H1 2026 interim report gives none.")
    acc("nsfr", "Net stable funding ratio", "available ÷ required stable funding", 100 * v["asf"] / v["rsf"], ["asf", "rsf"], pct, "Basel minimum 100%")
    acc("ltd", "Loan-to-deposit ratio", "(mortgages + loans to firms) ÷ (savings + current accounts)", 100 * (M + Lf) / (Dep + v["current_accounts"]), ["mortgages", "firm_loans", "savings", "current_accounts"], pct, NETLIST)
    # the home value the bank reads for the LTV and the mortgage risk weight (Jesse, 2 Dec 2026: a house-price plot in the tour)
    rf_ = T("I(Bk_rf)") if "I(Bk_rf)" in tr else rm
    # its client rates, the ALM desk's outputs (3 Dec 2026: to compare with the competitor's in one plot)
    acc("rate", "Mortgage rate", "ALM desk: FTP (30-yr point) + spread/2 + CEO step", 100 * rm, unit="%")
    acc("frate", "Firm-loan rate", "ALM desk: FTP (10-yr point) + spread/2 + CEO step", 100 * rf_, unit="%")
    acc("srate", "Savings rate", "ALM desk: FTP − spread/2 + CEO step", 100 * rs, unit="%")
    acc("house_price", "House price index", "home value ÷ value at the start × 100 (housing market)", 100 * T("I(Bk_p)"), [], "index", NETLIST + ": house price (B§bk_P)")
    acc("leverage", "Leverage ratio", "equity ÷ total assets", 100 * E / v["assets"], ["equity", "assets"], pct, "Basel LEV20.7: minimum 3%",
        note="On-balance-sheet exposure only (no derivatives or off-balance items in the model).")
    # LCR, simplified (feedback round 2 B1): Menkveld (2025) eq. 3-2 is HQLA / net cash outflow over 30 days; his p. 36 gives
    # the 10% run-off factor for less stable retail deposits (after BCBS 2013). Here HQLA = reserves, outflow = 10% of savings.
    acc("lcr", "LCR (simplified)", "reserves ÷ (10% × savings deposits)", 100 * v["reserves"] / (0.10 * Dep), ["reserves", "savings"], pct,
        NETLIST,
        note="Run-off rates are not modelled per deposit type; the 100% run-off of other banks' short deposits and any inflows are left out. "
             "The model bank holds no securities, so its only liquid asset is cash.")
    acc("roe", "Return on equity", "net profit ÷ equity", 100 * v["net_profit"] / E, ["net_profit", "equity"], "% a year", NETLIST)
    acc("margin10", "Mortgage rate over the 10-year rate", "mortgage rate − (market rate + 10-year term premium)", 100 * (rm - b["r_mkt"] - b["tp10"] - (T("I(Bk_dlg)") if "I(Bk_dlg)" in tr else 0)),
        unit="pp", source="ECB euro-area AAA yield curve, average 10y-1y spread 2004-2026 (+1.02 pp)", note="Dutch mortgages are mostly fixed for 10 years.")
    acc("nim", "Net interest margin", "net interest income ÷ interest-earning assets (reserves + mortgages + loans to firms)", 100 * v["nii"] / v["assets"],
        ["nii", "assets"], "% a year", "Definition (no regulatory minimum)")

    # Cash flow statement (M. Mendel, 26 Nov 2026), bank presentation of IAS 7: lending and deposit taking are operating
    # activities. Flows per year from the stocks: time derivatives on the output grid. Cash is the balancing item of the
    # balance sheet, so the net change in cash equals d(reserves)/dt minus d(central-bank borrowing)/dt is financing.
    # derivatives on the solver's own (fine) time steps, then sampled on the output grid: differencing on the 0.1-year
    # grid misses the crisis ramps (up to 0.027 a year off)
    sim = np.asarray(sim_years, dtype=float)
    raw = lambda k: np.nan_to_num(np.asarray(tr[k], dtype=float))
    dr = lambda y: np.interp(grid_years, sim, np.gradient(y, sim))
    cash_raw = raw("I(Bk_cash)")
    D = {"M": dr(raw("I(Bk_m)")), "Lf": dr(raw("I(Bk_lf)")), "Dep": dr(raw("I(Bk_dep)")), "W": dr(raw("I(Bk_w)")),
         "res": dr(np.maximum(cash_raw, 0)), "cb": dr(np.maximum(-cash_raw, 0))}
    acc("cf_profit", "Net profit", "net profit (income statement)", v["net_profit"], ["net_profit"], py,
        note="Impairments are already inside net profit and are a real cash outflow here: the model does not write the mortgage book down (cash is the balancing item), so they are not added back.")
    acc("cf_mortgages", "Mortgages: repaid − newly lent", "− d(mortgages)/dt: + when more is repaid than lent (the book shrinks), − when the book grows", -D["M"], ["mortgages"], py)
    acc("cf_firm_loans", "Firm loans: repaid − newly lent", "− d(loans to firms)/dt: + when more is repaid than lent, − when the book grows", -D["Lf"], ["firm_loans"], py)
    acc("cf_savings", "Savings deposits, net inflow", "+ d(savings deposits)/dt", D["Dep"], ["savings"], py)
    # the savings port in full (9 Dec 2026): what households pay in, and what goes on to the Financial market
    acc("savings_in", "Savings paid in by households", "the savings port current × its unit factor (each bank by its deposits)", np.interp(grid_years, sim, raw("I(Bk_sav_in)")) if "I(Bk_sav_in)" in tr else 0 * D["Dep"], ["savings"], py)
    acc("savings_out", "Savings into the securities market", "deposits ÷ start deposits × the savings at the start × (1 + 2% per pp the market return beats the savings rate)", np.interp(grid_years, sim, raw("I(Bk_sav_out)")) if "I(Bk_sav_out)" in tr else 0 * D["Dep"], ["savings"], py)
    acc("cf_interbank", "Deposits of other banks, net", "+ d(deposits of other banks)/dt", D["W"], ["interbank"], py)
    acc("cf_operating", "Cash flow from operating activities", "sum of the above",
        v["cf_profit"] + v["cf_mortgages"] + v["cf_firm_loans"] + v["cf_savings"] + v["cf_interbank"],
        ["cf_profit", "cf_mortgages", "cf_firm_loans", "cf_savings", "cf_interbank"], py)
    acc("cf_investing", "Cash flow from investing activities", "0", zero, unit=py, note="No securities or property in the model yet.")
    acc("cf_cb", "Central-bank borrowing, net", "+ d(central-bank borrowing)/dt", D["cb"], ["cb_borrowing"], py)
    acc("cf_dividend", "Dividend paid", "− dividend", -v["dividend"], ["dividend"], py)
    acc("cf_financing", "Cash flow from financing activities", "central-bank borrowing + dividend paid", v["cf_cb"] + v["cf_dividend"], ["cf_cb", "cf_dividend"], py)
    acc("cf_net", "Net change in cash", "operating + investing + financing", v["cf_operating"] + v["cf_investing"] + v["cf_financing"], ["cf_operating", "cf_investing", "cf_financing"], py)
    acc("cf_check", "Cash check", "net change in cash − d(reserves)/dt", v["cf_net"] - D["res"], ["cf_net", "reserves"], py,
        note="Zero up to the accuracy of the time grid.")
    # The interbank port (Jesse, 27 Nov 2026): a port pair like the other buses. Loans = net borrowing from the financial
    # sector, interest = net interest paid on it; the efforts are the rates the financial sector sets (the risk-free curve).
    acc("ib_position", "Net borrowing from the financial sector", "deposits of other banks + central-bank borrowing − reserves",
        W + v["cb_borrowing"] - v["reserves"], ["interbank", "cb_borrowing", "reserves"])
    acc("cf_ib_loans", "Interbank loans, net (port flow)", "d(net borrowing from the financial sector)/dt", D["W"] + D["cb"] - D["res"], ["ib_position"], py)
    acc("ib_interest", "Interbank interest, net (port flow)", "interest to other banks + to the central bank − interest on reserves",
        v["ie_interbank"] + v["ie_cb"] - v["ii_reserves"], ["ie_interbank", "ie_cb", "ii_reserves"], py)
    acc("ib_loan_rate", "Rate of other banks (port effort)", "risk-free short rate + premium", 100 * (rmk + prem), unit=pct)
    acc("rfr_short", "Risk-free rate, 3 months (port effort)", "set by the financial sector", 100 * rmk, unit=pct, source="ECB AAA curve (level, see the yield curve)")
    for k, T_ in (("10", "I(Bk_rfr10)"), ("30", "I(Bk_rfr30)")):
        if T_ in tr:
            acc("rfr_" + k, f"Risk-free rate, {k} years", "set by the financial sector", 100 * T(T_), unit=pct, source="ECB AAA curve (level, see the yield curve)")


    # Mortgage portfolio (30 Nov 2026, the ALM department's note on prepayment): vintages by remaining fixed-rate period,
    # prepayment, and the economic value as the Laplace transform of the book's cash flows at s = the new-loan rate.
    if "I(Bk_b1)" in tr:
        Bv = np.stack([T(f"I(Bk_b{i})") for i in range(1, N_VINT + 1)], axis=-1)
        cv = np.stack([T(f"I(Bk_cp{i})") for i in range(1, N_VINT + 1)], axis=-1)
        rn, th = T("I(Bk_rnew)"), T("I(Bk_theta)")
        ev, dur, cvx, cvx_fixed = ev_risk(Bv, cv, rn[:, None] * 0 + rn[:, None], th[:, None], b, uw=T("I(Bk_uw)")[:, None], free=(T("I(Bk_psav)") if "I(Bk_psav)" in tr else 0 * rn + b["pre_free"])[:, None])
        ev, dur, cvx, cvx_fixed = (np.asarray(x).reshape(-1) for x in (ev, dur, cvx, cvx_fixed))
        note = (f"Prepayment per vintage = {100 * b['pre_free']:.0f}% a year of the penalty-free allowance + movers × {100 * (1 - b['pre_port']):.0f}% who do not port the loan "
                f"+ {b['pre_beta']:g} × (coupon − new-loan rate − {100 * b['pre_theta']:.1f} pp), smoothed, at most the penalty-free allowance ({100 * b.get('pre_allow', 1):.0f}% a year, Charlier & van Bussel 2003; "
                f"above it the penalty takes the gain away, AFM) and {100 * b.get('pre_con', 0):.0f}% less for loans under water (Archer, Ling & McGill 1996). Prepaid money is lent again at today's rate.")
        acc("coupon", "Average coupon of the book", "Σ coupon money ÷ Σ balance over the vintages", 100 * T("I(Bk_cpn)"), unit=pct, source=NETLIST + ": mortgage portfolio",
            note="Each vintage keeps the rate it was lent at until its fixed-rate period ends (10 years).")
        acc("new_rate", "Rate for new mortgages", "share-weighted rate of both banks", 100 * rn, unit=pct)
        acc("prepay_refi", "Prepayments: refinancing", "Σ refinancing rate × balance over the vintages", T("I(Bk_refi)"), ["mortgages"], py, DEMO, note=note)
        # movers and porters made visible (4 Dec 2026): the moving rate comes from the housing model; porters keep their loan
        acc("moving_rate", "Moving rate (housing market)", "share of homeowners who move in a year (lower when homes are under water)", 100 * th, unit="%",
            source="Housing netlist (CPB) + DNB LTV distribution")
        acc("ported", "Movers who take their loan along (ported)", "moving rate × share ported × book: stays in the book at its coupon", th * b["pre_port"] * M, ["mortgages"], py, DEMO)
        acc("prepay_move", "Prepayments: movers who do not port", "moving rate (housing model) × share not ported × book", th * (1 - b["pre_port"]) * M, ["mortgages"], py, DEMO,
            note="The moving rate comes from the housing model (lower when homes are under water): the link with the housing market.")
        psav = T("I(Bk_psav)") if "I(Bk_psav)" in tr else 0 * M + b["pre_free"]
        acc("prepay_sav", "Prepayments: from savings", "penalty-free part from savings × book", psav * M, ["mortgages", "savings"], py, DEMO,
            note="Grows with the households' savings and with the gap between the mortgage coupon and the savings rate (Groot & Lejour 2018); at most the penalty-free allowance. The money leaves the deposits.")
        acc("prepay_total", "Prepayments (all)", "from savings + refinancing + movers who do not port", v["prepay_sav"] + v["prepay_refi"] + v["prepay_move"], ["prepay_sav", "prepay_refi", "prepay_move"], py, DEMO)
        # gross lending (7 Dec 2026, Jesse: 'prepayments 7, mortgages 1.2?'): what the bank lends out a year = the book's net
        # growth + prepaid money lent again + amortisation; the Mortgages line on the canvas shows this, next to prepayments
        acc("lent_gross", "Mortgages lent a year (gross)", "net book growth + prepayments + amortisation (book ÷ 60 years)", -v["cf_mortgages"] + v["prepay_total"] + M / b["T_amort"], ["mortgages", "prepay_total"], py)
        acc("prepay_carry", "Carry: income change from prepayments (+ gain, − loss)", "Σ prepaid a year (savings, refinancing, movers) × (today's rate − old coupon)", T("I(Bk_carry)"), ["prepay_total"], "model units / year²", DEMO,
            note="How fast prepayments lower the yearly income: each unit prepaid and lent again at today's rate earns (old coupon − today's rate) less a year from then on, "
                 "e.g. €100m at 4% repaid and lent again at 2.5% loses €1.5m a year (first-order carry).")
        acc("ev", "Economic value of the book", "Σ_i EV_i(s) at s = new-loan rate: the Laplace transform of each vintage's cash flows", ev, ["mortgages", "coupon", "new_rate"], source=DEMO,
            note="Cash flows until each vintage's rate reset (interest + repayments + prepayments), the rest at par at the reset. Flat curve, continuous discounting.")
        acc("ev_gain", "Economic value − book", "EV − mortgages: what the fixed coupons are worth above or below par", ev - M, ["ev", "mortgages"], source=DEMO)
        acc("duration", "Effective duration", "−(1/EV) dEV/ds, with prepayment reacting to the rate", dur, ["ev"], "years", DEMO,
            note="The first moment of the discounted cash flows (−L′/L).")
        acc("convexity", "Effective convexity", "(1/EV) d²EV/ds², with prepayment reacting to the rate", cvx, ["ev"], "years²", DEMO,
            note="Negative when rates fall below the coupons: prepayments rise just when the high coupons are worth most.")
        acc("convexity_fixed", "Convexity without the prepayment option", "(1/EV) d²EV/ds², prepayment held at today's level", cvx_fixed, ["ev"], "years²", DEMO)
    groups = [
        dict(id="balance", label="Balance sheet", sections=[
            dict(label="Assets", side="debit", accounts=["reserves", "mortgages", "firm_loans", "assets"]),
            dict(label="Liabilities", side="credit", accounts=["current_accounts", "savings", "interbank", "cb_borrowing", "liabilities"]),
            dict(label="Equity", side="credit", accounts=["equity", "liab_equity"]),
            dict(label="Reconciliation", side="", accounts=["balance_check"])]),
        dict(id="income", label="Income statement", sections=[
            dict(label="Interest income", accounts=["ii_mortgages", "ii_firms", "ii_reserves", "interest_income"]),
            dict(label="Interest expense", accounts=["ie_savings", "ie_interbank", "ie_cb", "interest_expense"]),
            dict(label="Result", accounts=["nii", "other_income", "total_income", "opex", "impairments", "pretax", "tax", "net_profit", "dividend", "retained"])]),
        # no equity statement since 26 Nov 2026 (Jesse): retained profit goes straight into equity on the balance sheet; the
        # cumulative accounts stay as the inputs of equity (open the equity line to see them)
        dict(id="cashflow", label="Cash flow statement", sections=[
            dict(label="Operating activities", accounts=["cf_profit", "cf_mortgages", "cf_firm_loans", "cf_savings", "cf_interbank", "cf_operating"]),
            dict(label="Investing activities", accounts=["cf_investing"]),
            dict(label="Financing activities", accounts=["cf_cb", "cf_dividend", "cf_financing"]),
            dict(label="Result", accounts=["cf_net", "cf_check"])]),
        dict(id="ratios", label="Metrics", sections=[
            dict(label="Solvency (ALM Desk channel 1)", accounts=["rw_mortgages", "rwa", "tier1", "leverage"]),
            dict(label="Liquidity (ALM Desk channel 2)", accounts=["asf", "rsf", "nsfr", "ltd", "lcr"]),
            dict(label="Profitability", accounts=["roe", "nim", "margin10"]),
            dict(label="Client rates (ALM desk outputs)", accounts=["rate", "frate", "srate"]),
            dict(label="Housing market (read for the LTV)", accounts=["house_price"])]),
    ]
    if "ev" in v:
        groups.append(dict(id="portfolio", label="Mortgage portfolio", sections=[
            dict(label="Rates", accounts=["coupon", "new_rate"]),
            dict(label="Prepayments", accounts=["prepay_total", "prepay_sav", "prepay_refi", "prepay_move", "moving_rate", "ported", "prepay_carry"]),
            dict(label="Interest-rate risk (economic value)", accounts=["ev", "ev_gain", "duration", "convexity", "convexity_fixed"])]))
    values = {k: [round(float(x), 4) if keep else None for x, keep in zip(a, valid)] for k, a in v.items()}
    return dict(version="bank-ledger-1", groups=groups, accounts=defs, values=values, thresholds=THRESHOLDS,
                links=[["income", "balance", "Retained profit → equity"], ["balance", "ratios", "Balance-sheet items"], ["income", "ratios", "Net profit"],
                       ["balance", "cashflow", "Changes in stocks"], ["income", "cashflow", "Net profit"]],
                basis="Statements built from the bank netlist's stocks and flows. Cash is the balancing item; current accounts are on the sheet but not yet connected to the model.")


def ledger_comp(tr: dict, b: dict, e: dict, grid_years: np.ndarray, sim_years: np.ndarray, valid: np.ndarray) -> dict:
    """The competitor bank's statements (26 Nov 2026, Jesse: 'I still want the accounting in the competitor bank'): the same
    layout as My Bank's (income statement, balance sheet, metrics), from the competitor's stocks and flows in the same run.
    No firm loans or current accounts (its banking book is mortgages, savings and deposits of other banks)."""
    T = lambda k: np.interp(grid_years, sim_years, np.nan_to_num(np.asarray(tr[k], dtype=float)))
    Mc, Dep, W, E, cash = T("I(Bk_mc)"), T("I(Bk_depc)"), T("I(Bk_wc)"), T("I(Bk_ec)"), T("I(Bk_cashc)")
    Lfc = T("I(Bk_lfc)") if "I(Bk_lfc)" in tr else 0 * Mc       # its loans to firms (30 Nov 2026)
    rfc = T("I(Bk_rfc)") if "I(Bk_rfc)" in tr else 0 * Mc
    rmc, rs, prem, uw, rmk, rw_m = T("I(Bk_rmc)"), T("I(Bk_rsc)" if "I(Bk_rsc)" in tr else "I(Bk_rs)"), T("I(Bk_prem)"), T("I(Bk_uw)"), T("I(Bk_rmk)"), T("I(Bk_rw_m)")
    gap, py, pct = b["gap_penalty_pp"] / 100, "model units / year", "%"
    v: dict[str, np.ndarray] = {}
    defs: dict[str, dict] = {}

    zero = 0 * Mc
    def acc(key, label, formula, value, inputs=(), unit="model units", source=NETLIST + ": competitor", note=""):
        defs[key] = dict(id=key, label=label, formula=formula, inputs=list(inputs), unit=unit, source=source, note=note, sign=1)
        if key in MIN:
            defs[key]["minimum"] = MIN[key]
        v[key] = np.asarray(value, dtype=float)

    acc("reserves", "Cash and central-bank reserves", "max(cash, 0)", np.maximum(cash, 0))
    acc("mortgages", "Mortgages", "the competitor's mortgage book", Mc)
    acc("firm_loans", "Loans to firms", "its firm-loan book (short: 1.3 years)", Lfc)
    acc("assets", "Total assets", "reserves + mortgages + loans to firms", v["reserves"] + Mc + Lfc, ["reserves", "mortgages", "firm_loans"])
    acc("savings", "Savings deposits", "start + savings moved from My Bank after a rise of its savings rate (its CEO); its growth is funded by other banks", Dep)
    acc("interbank", "Deposits of other banks", "funds its growth; withdrawn in the crisis", W)
    acc("cb_borrowing", "Central-bank borrowing", "max(−cash, 0)", np.maximum(-cash, 0))
    acc("liabilities", "Total liabilities", "savings + other banks + central bank", Dep + W + v["cb_borrowing"], ["savings", "interbank", "cb_borrowing"])
    acc("equity", "Equity", "opening equity + retained profit", E)
    acc("liab_equity", "Total liabilities and equity", "total liabilities + equity", v["liabilities"] + E, ["liabilities", "equity"])
    acc("balance_check", "Balance check", "total assets − total liabilities and equity", v["assets"] - v["liab_equity"], ["assets", "liab_equity"])
    rmbc = T("I(Bk_rmbc)") if "I(Bk_rmbc)" in tr else rmc   # its book's average coupon (its own ladder, 2 Dec 2026)
    acc("ii_mortgages", "Interest on mortgages", "average coupon of its book × mortgages", rmbc * Mc, ["mortgages", "coupon"], py)
    acc("coupon", "Average coupon of its book", "Σ coupon money ÷ Σ balance over its vintages", 100 * rmbc, unit=pct,
        note="Its own ladder of 10 vintages: each keeps its rate until the reset; customers can switch bank only at the reset.")
    if "I(Bk_refic)" in tr:
        th, sc = T("I(Bk_theta)"), T("I(Bk_sce)") if "I(Bk_sce)" in tr else T("I(Bk_sc)")
        a_ = N_VINT / b["T_fix"]
        acc("prepay_refi", "Prepayments: refinancing", "Σ refinancing rate × balance over its vintages", T("I(Bk_refic)"), ["mortgages"], py, DEMO)
        acc("prepay_move", "Prepayments: movers who do not port", "moving rate × share not ported × its book", th * (1 - b["pre_port"]) * Mc, ["mortgages"], py, DEMO)
        acc("moving_rate", "Moving rate (housing market)", "share of homeowners who move in a year", 100 * th, unit="%")
        acc("ported", "Movers who take their loan along (ported)", "moving rate × share ported × its book", th * b["pre_port"] * Mc, ["mortgages"], py, DEMO)
        psav = T("I(Bk_psav)") if "I(Bk_psav)" in tr else 0 * Mc + b["pre_free"]
        acc("prepay_sav", "Prepayments: from savings", "penalty-free part from savings × its book", psav * Mc, ["mortgages"], py, DEMO)
        acc("prepay_total", "Prepayments (all)", "from savings + refinancing + movers who do not port", v["prepay_sav"] + v["prepay_refi"] + v["prepay_move"], ["prepay_sav", "prepay_refi", "prepay_move"], py, DEMO)
        acc("switch_in", "Switching in at the reset", "s × My Bank's resetting vintage − (1 − s) × its own; s = loyal at start shares + the rest by the rate gap", a_ * (sc * T(f"I(Bk_b{N_VINT})") - (1 - sc) * T(f"I(Bk_bc{N_VINT})")), ["mortgages"], py,
            note="Customers choose a bank only when their fixed rate ends; inside the fixed period the penalty takes away the gain of leaving.")
    acc("ii_reserves", "Interest on cash and other assets", f"{b.get('cash_yield', 1):.3f} × market rate × cash and other assets", b.get("cash_yield", 1.0) * rmk * v["reserves"], ["reserves"], py, CASHY)
    acc("ii_firms", "Interest on loans to firms", "its firm-loan rate (10-year point) × loans to firms", rfc * Lfc, ["firm_loans"], py)
    acc("interest_income", "Interest income", "sum of the above", v["ii_mortgages"] + v["ii_firms"] + v["ii_reserves"], ["ii_mortgages", "ii_firms", "ii_reserves"], py)
    acc("ie_savings", "Interest on savings", "its savings rate × savings deposits", rs * Dep, ["savings"], py)
    acc("ie_interbank", "Interest to other banks", "(market rate + premium) × deposits of other banks", (rmk + prem) * W, ["interbank"], py)
    acc("ie_cb", "Interest to the central bank", "(market rate + 1 pp) × central-bank borrowing", (rmk + gap) * v["cb_borrowing"], ["cb_borrowing"], py)
    acc("interest_expense", "Interest expense", "sum of the above", v["ie_savings"] + v["ie_interbank"] + v["ie_cb"], ["ie_savings", "ie_interbank", "ie_cb"], py)
    acc("nii", "Net interest income", "interest income − interest expense", v["interest_income"] - v["interest_expense"], ["interest_income", "interest_expense"], py)
    shape_c = T("I(Bk_shape)")
    acc("impairments", "Impairments", "underwater losses on mortgages + expected loss on firm loans + crisis losses on its loans", b["loss_uw"] * uw * Mc + e.get("lf_loss", 0.0) * Lfc + (b.get("loss_crisis", 0) if (b.get("funding_cut", 0) > 0 or b.get("premium_pp", 0) > 0) else 0.0) * shape_c * (Mc + Lfc), ["mortgages"], py)
    acc("other_income", "Other income (fees, commissions, other results)", "as My Bank's", zero + b["other_income"] * (b.get("competitor", 0) > 0), [], py)
    acc("total_income", "Total income", "net interest income + other income", v["nii"] + v["other_income"], ["nii", "other_income"], py)
    acc("opex", "Operating expenses", f"cost/income {100 * b['cost_income']:.1f}% × total income", b["cost_income"] * v["total_income"], ["total_income"], py)
    acc("pretax", "Profit before tax", "total income − operating expenses − impairments", v["total_income"] - v["opex"] - v["impairments"], ["total_income", "opex", "impairments"], py)
    acc("tax", "Income tax", f"{100 * b['tax_rate']:.1f}% × profit before tax", b["tax_rate"] * v["pretax"], ["pretax"], py)
    acc("net_profit", "Net profit", "profit before tax − income tax", v["pretax"] - v["tax"], ["pretax", "tax"], py)
    acc("dividend", "Dividend", f"payout {100 * b['payout']:.1f}% × net profit (as My Bank)" if b.get("payout", -1) >= 0 else "the same payout per unit of equity as My Bank (at rest: its own start profit)",
        b["payout"] * v["net_profit"] if b.get("payout", -1) >= 0 else e.get("payc", e["pay0"]) * E / b["E0"], ["net_profit"] if b.get("payout", -1) >= 0 else ["equity"], py)
    acc("retained", "Retained profit", "net profit − dividend", v["net_profit"] - v["dividend"], ["net_profit", "dividend"], py)
    acc("rwa", "Risk-weighted assets", f"risk weight × mortgages + {100 * b['rw_firm']:.0f}% × loans to firms", rw_m * Mc + b["rw_firm"] * Lfc, ["mortgages", "firm_loans"], source=DNB_RW)
    acc("tier1", "Tier 1 capital ratio (CET1)", f"{100 * b['cet1_share']:.1f}% of equity (CET1 capital) ÷ risk-weighted assets", 100 * b["cet1_share"] * E / np.maximum(v["rwa"], 1e-9), ["equity", "rwa"], pct, "target of its desk")
    acc("nsfr", "Net stable funding ratio", "(90% × savings + equity + 50% × other funding) ÷ (65% × mortgages + 50% × loans to firms + the fixed term)", 100 * (b["asf_dep"] * Dep + E + b["asf_w"] * W) / np.maximum(b["rsf_m"] * Mc + b["rsf_f"] * Lfc + e.get("rsf_x", 0.0), 1e-9), ["savings", "equity", "mortgages", "firm_loans"], pct, BASEL_NSF)
    acc("ltd", "Loan-to-deposit ratio", "(mortgages + loans to firms) ÷ savings", 100 * (Mc + Lfc) / np.maximum(Dep, 1e-9), ["mortgages", "firm_loans", "savings"], pct, NETLIST)
    acc("leverage", "Leverage ratio", "equity ÷ total assets", 100 * E / np.maximum(v["assets"], 1e-9), ["equity", "assets"], pct, "Basel LEV20.7")
    acc("share", "Market share of mortgages", "its book ÷ the market's", 100 * T("I(Bk_sharec)"), ["mortgages"], pct)
    acc("rate", "Its mortgage rate", "its own ALM desk: Tier 1 → spread, NSFR → FTP (sharper targets, stronger gains)", 100 * rmc, unit=pct)
    acc("frate", "Its firm-loan rate", "u1c - 0.49 pp + (10-yr move - 30-yr move) + its step: the 10-year point", 100 * rfc, unit=pct)
    acc("fshare", "Its share of new firm loans", "by the firm-loan rate gap (logit)", 100 * T("I(Bk_sf)") if "I(Bk_sf)" in tr else 0 * Mc, unit=pct)
    acc("srate", "Its savings rate", "My Bank's savings rate + its CEO's step", 100 * rs, unit=pct)
    # its port flows (27 Nov 2026, Jesse: the competitor's flows on the canvas), as My Bank's cash flow statement
    sim = np.asarray(sim_years, dtype=float)
    raw = lambda k: np.nan_to_num(np.asarray(tr[k], dtype=float))
    dr = lambda y: np.interp(grid_years, sim, np.gradient(y, sim))
    cr = raw("I(Bk_cashc)")
    D = {"M": dr(raw("I(Bk_mc)")), "Lf": dr(raw("I(Bk_lfc)")) if "I(Bk_lfc)" in tr else 0 * Mc, "Dep": dr(raw("I(Bk_depc)")), "W": dr(raw("I(Bk_wc)")), "res": dr(np.maximum(cr, 0)), "cb": dr(np.maximum(-cr, 0))}
    acc("cf_profit", "Net profit", "net profit (income statement)", v["net_profit"], ["net_profit"], py)
    acc("cf_mortgages", "Mortgages: repaid − newly lent", "− d(mortgages)/dt: + when more is repaid than lent (the book shrinks), − when the book grows", -D["M"], ["mortgages"], py)
    if "prepay_total" in v:   # gross lending, as for My Bank (7 Dec 2026)
        acc("lent_gross", "Mortgages lent a year (gross)", "net book growth + prepayments + amortisation (book ÷ 60 years)", -v["cf_mortgages"] + v["prepay_total"] + Mc / b["T_amort"], ["mortgages", "prepay_total"], py)
    acc("cf_firm_loans", "Firm loans: repaid − newly lent", "− d(loans to firms)/dt: + when more is repaid than lent, − when the book grows", -D["Lf"], ["firm_loans"], py)
    acc("cf_savings", "Savings deposits, net inflow", "+ d(savings deposits)/dt", D["Dep"], ["savings"], py)
    acc("savings_in", "Savings paid in by households", "the savings port current × its unit factor (by its deposits)", np.interp(grid_years, sim, raw("I(Bk_sav_inc)")) if "I(Bk_sav_inc)" in tr else 0 * D["Dep"], ["savings"], py)
    acc("savings_out", "Savings into the securities market", "its deposits ÷ start × the savings at the start × the return-gap factor", np.interp(grid_years, sim, raw("I(Bk_sav_outc)")) if "I(Bk_sav_outc)" in tr else 0 * D["Dep"], ["savings"], py)
    acc("cf_interbank", "Deposits of other banks, net", "+ d(deposits of other banks)/dt", D["W"], ["interbank"], py)
    acc("cf_operating", "Cash flow from operating activities", "sum of the above", v["cf_profit"] + v["cf_mortgages"] + v["cf_firm_loans"] + v["cf_savings"] + v["cf_interbank"],
        ["cf_profit", "cf_mortgages", "cf_firm_loans", "cf_savings", "cf_interbank"], py)
    acc("cf_cb", "Central-bank borrowing, net", "+ d(central-bank borrowing)/dt", D["cb"], ["cb_borrowing"], py)
    acc("cf_dividend", "Dividend paid", "− dividend", -v["dividend"], ["dividend"], py)
    acc("cf_financing", "Cash flow from financing activities", "central-bank borrowing + dividend paid", v["cf_cb"] + v["cf_dividend"], ["cf_cb", "cf_dividend"], py)
    acc("cf_net", "Net change in cash", "operating + financing", v["cf_operating"] + v["cf_financing"], ["cf_operating", "cf_financing"], py)
    acc("ib_position", "Net borrowing from the financial sector", "deposits of other banks + central-bank borrowing − reserves", W + v["cb_borrowing"] - v["reserves"], ["interbank", "cb_borrowing", "reserves"])
    acc("cf_ib_loans", "Interbank loans, net (port flow)", "d(net borrowing from the financial sector)/dt", D["W"] + D["cb"] - D["res"], ["ib_position"], py)
    acc("ib_interest", "Interbank interest, net (port flow)", "interest to other banks + to the central bank − interest on reserves",
        v["ie_interbank"] + v["ie_cb"] - v["ii_reserves"], ["ie_interbank", "ie_cb", "ii_reserves"], py)
    acc("ib_loan_rate", "Rate of other banks (port effort)", "risk-free short rate + premium", 100 * (rmk + prem), unit=pct)
    acc("rfr_short", "Risk-free rate, 3 months (port effort)", "set by the financial sector", 100 * rmk, unit=pct)
    groups = [
        dict(id="balance", label="Balance sheet", sections=[
            dict(label="Assets", side="debit", accounts=["reserves", "mortgages", "firm_loans", "assets"]),
            dict(label="Liabilities", side="credit", accounts=["savings", "interbank", "cb_borrowing", "liabilities"]),
            dict(label="Equity", side="credit", accounts=["equity", "liab_equity"]),
            dict(label="Reconciliation", side="", accounts=["balance_check"])]),
        dict(id="income", label="Income statement", sections=[
            dict(label="Interest income", accounts=["ii_mortgages", "ii_firms", "ii_reserves", "interest_income"]),
            dict(label="Interest expense", accounts=["ie_savings", "ie_interbank", "ie_cb", "interest_expense"]),
            dict(label="Result", accounts=["nii", "other_income", "total_income", "opex", "impairments", "pretax", "tax", "net_profit", "dividend", "retained"])]),
        dict(id="ratios", label="Metrics", sections=[
            dict(label="Solvency", accounts=["rwa", "tier1", "leverage"]),
            dict(label="Liquidity", accounts=["nsfr", "ltd"]),
            dict(label="Market", accounts=["share", "fshare", "rate", "coupon", "frate", "srate"])]),
        dict(id="cashflow", label="Cash flow statement", sections=[
            dict(label="Operating activities", accounts=["cf_profit", "cf_mortgages", "cf_firm_loans", "cf_savings", "cf_interbank", "cf_operating"]),
            dict(label="Financing activities", accounts=["cf_cb", "cf_dividend", "cf_financing"]),
            dict(label="Net", accounts=["cf_net"])]),
    ]
    if "prepay_refi" in v:
        groups.append(dict(id="portfolio", label="Mortgage portfolio", sections=[dict(label="Prepayments and switching", accounts=["prepay_total", "prepay_sav", "prepay_refi", "prepay_move", "moving_rate", "ported", "switch_in"])]))
    values = {k: [round(float(x), 4) if keep else None for x, keep in zip(a, valid)] for k, a in v.items()}
    return dict(version="bank-ledger-comp-1", groups=groups, accounts=defs, values=values, links=[], thresholds=THRESHOLDS,
                basis="The competitor's statements, from its stocks and flows in the same run.")


def ledger_gov(tr: dict, b: dict, grid_years: np.ndarray, sim_years: np.ndarray, valid: np.ndarray) -> dict:
    """The Tax administration's statements (9 Dec 2026, Jesse: 'a dashboard in the tax administration, as the bank's'): the
    budget (income tax and VAT in, the owner-occupier subsidy out) and the account, from the run's own flows."""
    T = lambda k: np.interp(grid_years, sim_years, np.nan_to_num(np.asarray(tr[k], dtype=float))) if k in tr else 0 * grid_years
    tax, vat, sub, acc_ = T("I(Income_tax)"), T("I(Vat)"), T("I(Bk_gov_sub)"), T("I(Bk_gov_acc)")
    gross, cons = T("I(Incomeactual)"), T("I(Consumption)")
    v: dict[str, np.ndarray] = {}
    defs: dict[str, dict] = {}
    py, src = "model units / year", "Bank netlist: Government"

    def acc(key, label, formula, value, inputs=(), unit=py, note=""):
        defs[key] = dict(id=key, label=label, formula=formula, inputs=list(inputs), unit=unit, source=src, note=note, sign=1)
        v[key] = np.asarray(value, dtype=float)

    acc("income_tax", "Income tax", "income-tax rate × gross income (B§Income_tax, at the income port)", tax)
    acc("vat", "VAT", "VAT rate ÷ (1 + VAT rate) × consumption (B§VAT, at the consumption port)", vat)
    acc("revenue", "Revenue", "income tax + VAT", tax + vat, ["income_tax", "vat"])
    acc("subsidy", "Owner-occupier subsidy", "the scenario's step + the Housing ministry's controller (closed loop)", sub)
    acc("result", "Revenue − subsidy", "revenue − subsidy (other spending is not in the model)", tax + vat - sub, ["revenue", "subsidy"])
    acc("revenue_change", "Revenue above the start", "revenue − revenue at the start", tax + vat - (tax + vat)[0], ["revenue"])
    acc("account", "Account: change since the start", "∫ (revenue above the start − subsidy) dt", acc_, ["revenue_change", "subsidy"], "model units")
    acc("tax_rate", "Income-tax rate", "income tax ÷ gross income", 100 * tax / np.maximum(gross, 1e-9), ["income_tax"], "%", "Start rate 30%: a demo value to source.")
    acc("vat_rate", "VAT rate", "VAT ÷ (consumption − VAT)", 100 * vat / np.maximum(cons - vat, 1e-9), ["vat"], "%", "Start rate 15%: a demo value to source.")
    groups = [dict(id="budget", label="Budget", sections=[dict(label="Revenue", accounts=["income_tax", "vat", "revenue"]),
                                                          dict(label="Spending", accounts=["subsidy"]),
                                                          dict(label="Result", accounts=["result"])]),
              dict(id="account", label="Account", sections=[dict(label="Account", accounts=["revenue_change", "account"]),
                                                            dict(label="Rates", accounts=["tax_rate", "vat_rate"])])]
    values = {k: [round(float(x), 4) if keep else None for x, keep in zip(a, valid)] for k, a in v.items()}
    return dict(version="gov-ledger-1", groups=groups, accounts=defs, values=values, links=[], thresholds={},
                basis="The Tax administration's books, from the run's own flows: income tax and VAT in, the subsidy out.")
