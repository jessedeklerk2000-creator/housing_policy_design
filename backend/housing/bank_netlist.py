"""Bank controls: the ALM desk as the controller of a coupled bank + housing netlist (experimental, 20 Nov 2026).

A SEPARATE netlist, built at run time from a copy of the housing netlist lines; the housing model itself is untouched.
Bank and ALM structure after B.S.R. Menkveld (MSc thesis, TU Delft), coupled to the housing netlist where the netlist
already has the ports:
  - Mortgage book: the netlist's own debt integrator B§Mortgage_Debt. The outside input I§Mortgages becomes endogenous:
      dM/dt = theta*V*l_new - theta*M - M/T   (movers re-borrow at today's value within LTV/LTI limits; amortisation)
    with theta lower when underwater (ESB 2017) and V = V0 * house price / start price.
  - Mortgage rate r_m = FTP + spread drives B§Mortgage_interest (debt x rate) instead of the fixed Interest_Rates input.
    The netlist's rate channel is weak (+1 pp -> -0.12% price), so the change is multiplied by k_rate (calibrated to DNB 2023).
  - Savings rate r_s = FTP - spread drives B2, the savings-interest flow (L15), which was a constant 5.
  - Government: the owner-occupied subsidy source, a user-set step (a disturbance, not a controller here).
  - Crisis: starts at the other banks only (26 Nov 2026): they withdraw wholesale funding and raise the interbank premium.
    Timing follows the netlist's W-shaped firm-credit path (I8), used as a clock only. No direct shock at the firms:
    the bank passes the funding loss on through its own firm lending (credit supply, Khwaja & Mian 2008) and its rates.
  - ALM desk: PI on FTP for the loan-to-FUNDING ratio (loans / (deposits + wholesale funding); Menkveld uses
    loan-to-deposit, which a funding run does not move) and PI on the spread for the Tier 1 ratio.
Covid: the netlist's own Covid shock at the firms stays in (Jesse, 20 Nov 2026).
Bank sizes in illustrative units (book 100 = the netlist's debt start). Time: 6 sim-s = 1 year.
Numbers are demo choices by Claude (20 Nov 2026), see BANK_DEFAULTS; not calibrated to any real bank.
"""
from __future__ import annotations
from functools import lru_cache
import math
import numpy as np
from scipy.stats import norm
from . import ngspice
from .bank_ledger import ledger as bank_ledger, prepay_hazard, N_VINT
from .scenario import YEAR_AT_RAW_ZERO, Scenario, build, evaluate

YR = 6.0
T0 = 6.01  # .tran start (sim-s): year 0 of the traces

# The netlist base: the "crisis on its own" setup of the guided tour (equilibrium start, open loop, no subsidy, flat
# income and interest), with mortgages handed to the bank and the shock at the firms switched off below.
BASE = dict(bank=True, crisis_scale=2, covid_scale=0, crisis_w=True, crisis_w_start_yr=2007.8, crisis_w_fall_yr=0.8,
            crisis_w_scale=1, crisis_w_on_yr=0.8, crisis_w_recovery_yr=0.8, crisis_w_floor=0, crisis_start_yr=2011.1,
            rental_subsidy=False, share_control=False, feedback=False, param_scale={}, subsidy_path="historical",
            subsidy_scale=0, income_path="stable", income_growth_pct=0, income_scale=1, mortgage_scale=0,
            interest_path="flat", crisis_mortgage_cut=0, inflation_pct=0, reference_base=90.64, target_growth_pct=0,
            controller="zn", equilibrium_start=True)

BANK_DEFAULTS = dict(
    # Balance sheet: total assets = 100 (9 Dec 2026, the bank's ALM contact: 'start from a 100/100 balance sheet'). Source:
    # a large Dutch bank, Interim Report 2026 (H1, 30 June 2026), consolidated statement of financial position p. 48 and
    # the residential mortgage table: total assets EUR 668.6 bn = 100. Dutch mortgages 209.7 bn -> 31.36; other loans and
    # advances to customers 494.2 - 209.7 bn -> 42.55 (firms: trade, industry, services, food & agri, international);
    # deposits from customers 445.4 bn -> 66.61; equity 57.7 bn -> 8.63; the rest of the liabilities (debt securities in
    # issue 118.2, deposits of credit institutions 18.0, subordinated 5.7, derivatives and other) -> W0 24.76; cash and
    # other assets (cash 58.3, loans to banks 32.7, securities 39.2, derivatives and other) are the balancing item, 26.08.
    # (Was: illustrative M0 100, Lf0 40, W0 35, E0 8.5, Dep0 110.)
    M0=31.363, Lf0=42.553, W0=24.756, E0=8.631, Dep0=66.612,
    # Income (same report, p. 6, half-year x 2; % of total assets): other income = net fee and commission income 1,264m +
    # other results 813m -> 0.621 a year, held constant (fees, commissions, trading, leasing: the bank's non-interest
    # income). Operating expenses = cost_income x (NII + other income); cost/income 50.2% (incl. levies) as the input
    # (the contact's suggestion). Tax: income tax 990m / operating profit before tax 3,684m = 26.9% (effective).
    # cet1_share: the share of equity that counts as CET1 capital, 51.3 bn (CET1 capital, p. 38) / 57.7 bn = 0.889, so the
    # Tier 1 ratio (CET1 / RWA) starts at the reported 20.2%. (A fixed deduction of 0.954 instead stopped ngspice's
    # operating point in the crisis runs with the desk on.)
    other_income=0.621, cost_income=0.502, tax_rate=0.269, cet1_share=0.889,
    # payout (11 Dec 2026, Jesse: 'the bank should make profit instead of just paying more dividends'): the share of net
    # profit paid out; the rest is retained and adds to equity. Same report, statement of changes in equity, H1 2026:
    # payments on Rabobank Certificates 225m + on Capital Securities 68m = 293m of net profit 2,694m = 10.9% ('the lion's
    # share of net profit to retained earnings', p. 38). payout < 0: the old rule (pay0 x E/E0: all start profit paid
    # out, so equity is at rest at the start). With 10.9% equity grows, so Tier 1 rises in a flat economy.
    # Default -1 (the old rule) until Jesse decides: with 10.9% and a balance sheet that does not grow, equity grew 8.6 ->
    # 33 in 29 years (Tier 1 77%), and the Tier 1 desk cut its margin until NII was negative to hold its target.
    payout=-1.0,
    # Firm-loan margin: the report's interest on loans to customers (10,500m x 2 / 494.2 bn = 4.25%) with mortgages at the
    # model's 3.70% leaves 4.65% on the other customer loans, 1.44 pp above the model's maturity-priced 3.21% (derived by Claude).
    firm_margin=0.0144,
    # Rates and costs at the start from the same report's note 1 (net interest income, H1 2026 x 2), 11 Dec 2026 (Jesse:
    # 'everything is in the report'). Before, the start NII was 2.05% of total assets against the report's 1.93% (its
    # rolling net interest margin, p. 23), so the net profit was 0.96% instead of the RoA 0.82%.
    #  - savings rate 1.62% = interest on deposits from customers 3,602m x 2 / 445.4 bn; with the mortgage rate kept at
    #    3.70% that gives ftp0 = (3.70 + 1.62)/2 = 2.66% and s0 = 3.70 - 1.62 = 2.08 pp (Menkveld eq. 3-4, 3-8)
    #  - wholesale funding 2.86% = the other interest expense (5,965 - 3,602 = 2,363m) x 2 / 165.5 bn, so w_prem = 2.86 - 2.50 = 0.36 pp
    #  - cash_yield: the cash-and-other bucket (cash, loans to banks, securities, derivatives and other, 174.4 bn) earned
    #    1,913m x 2 (interest on cash, credit institutions, FVOCI, trading, other, minus the hedge result) = 2.19%, which is
    #    0.877 x the market rate 2.5% (part of the bucket, e.g. derivatives, earns no interest). A shortfall (negative cash)
    #    is still borrowed at the full market rate + the penalty.
    #  - loss_ttc: impairments 'through the cycle around 20 basis points' of the private-sector loans (p. 23; H1 2026: 24
    #    bp). The mortgage part comes from the underwater share (loss_uw); the rest is an expected loss on the firm book.
    cash_yield=0.877, loss_ttc=0.0020,
    # NSFR at the start. The H1 2026 report gives no NSFR ('comfortably within regulatory limits', p. 44); the latest
    # group figure found is 134.79% (Pillar 3 report Q3 2022). The model's own ASF/RSF factors give 194%, because it holds
    # no RSF for derivatives and other assets and counts all deposits as retail (corporate deposits get 50% ASF in Basel).
    # rsf_x: one fixed RSF term for what the model leaves out, sized so the start NSFR is nsfr_start_pct (0 = no term).
    # OPEN: the 2026 group NSFR (Pillar 3) would replace the 2022 value.
    nsfr_start_pct=134.79,
    theta0=0.06, uw_mobility=0.22, T_amort=60.0, ltv_cap=1.0, lti0=0.95, soft=0.05, sigma_ltv=0.45,
    loss_uw=0.004, rw_lo=0.12, rw_hi=0.45, ltv_split=0.55, eta_dep=0.054, tau_dep=1.0, r_mkt=0.025, ftp0=0.0266, s0=0.0208, w_prem=0.0036,
    Kp_ftp=0.05, Ki_ftp=0.05, Kp_s=0.20, Ki_s=0.20,           # ALM desk (PI on FTP and on the spread)
    # NII desk (Jesse, 4 Dec 2026, after the bank's ALM meeting: 'net interest income is what they steer on'). desk_nii = 1
    # replaces My Bank's two loops by one controller on net interest income (NII): a PI on the NII error moves the client
    # margin s (mortgage rate + s/2, savings rate - s/2). Tier 1 and NSFR are only constraints:
    # 11 Dec 2026 (Jesse, later): 'the banks still account for Tier 1 and NSFR, but not as the main steering factor: set
    # them as hard constraints ... maybe a switching regime'. Override (switching) control: NII is the main loop; when a
    # ratio falls below its floor the constraint takes over: a high-gain term pushes the margin up (Tier 1: Kh_t1 x
    # shortfall, both decimals: 10 = +1 pp margin per 0.1 pp short) or the FTP up (NSFR: Kh_nsfr x shortfall: 2 = +0.2 pp
    # FTP per 10 pp short). Anti-windup: the NII integrator stops while the Tier 1 floor binds, so the two do not fight.
    # Gains and floors: demo values (Claude's choice). Kc_t1 / Kc_nsfr are no longer used. Before (4 Dec 2026):
    #   Tier 1 below its floor -> the NII target is raised (capital comes from retained income): + Kc_t1 x shortfall (pp) %
    #   NSFR below its floor   -> the FTP rises (more for savings and stable funding): Kc_nsfr pp per pp of shortfall
    # The competitor keeps the Tier 1 / NSFR desk. alco_nii_pct: the ALCO's change of the NII target (% of the start NII)
    # from step_year on. ALL VALUES BELOW ARE DEMO VALUES (Claude's choice, no source): gains tuned in simulation, floors
    # 12% Tier 1 (start 13.7%) and 115% NSFR (start 126%).
    desk_nii=0.0, Kp_nii=0.1, Ki_nii=0.1, alco_nii_pct=0.0, t1_floor_pct=12.0, nsfr_floor_pct=115.0, Kc_t1=30.0, Kc_nsfr=0.6, Kh_t1=10.0, Kh_nsfr=2.0,
    # eta_dep (26 Nov 2026): savings deposits rise 5.4% per pp the savings rate rises against the market rate: Drechsler,
    # Savov & Schnabl (2017, QJE 132(4); NBER WP 22152 p. 26): a 54 bp wider savings spread goes with 2.9% lower savings
    # deposit growth, a price elasticity of -5.4 (US 1994-2014; applying it to the Netherlands is an assumption). The money
    # leaves the banking system (bonds, funds): the households' alternative to savings, here implicit.
    # Menkveld (2025) eq. 3-4 and 3-8: FTP = (loan + savings)/2, spread = loan - savings, so loan = FTP + spread/2.
    # spread0 2.2% and the spread gains 0.20 give exactly the dynamics of the earlier FTP +/- s form (s0 1.1%, gains 0.10).
    # Rate-channel gain, recalibrated 7 Dec 2026 (Jesse approved; was 300, a demo choice that gave -37% after 5 years for
    # +2.5 pp). Target: DNB Analysis 'Borrowing capacity and house prices' (2023, p. 8): +2.5 pp mortgage rate, no income
    # growth -> house prices about -14% after five years; literature range 5.2-8.6% per pp (its Table 2). Open loop, calm
    # run, +2.5 pp at all maturities: k_rate 110 gives -14.1% after 5 years and about -23% in the long run (DNB: elasticity
    # to borrowing capacity ~1; +2.5 pp on a 30-year annuity at 3.7% cuts borrowing capacity by ~25%). Settles up to 500.
    # 9 Dec 2026: 110 -> 94, recalibrated to the same DNB target (-14.1% after five years) without the historical subsidy
    # path, which the ALM model no longer runs by default (110 gave -16.3% without it)
    k_rate=94.0,
    funding_cut=0.5,       # share of wholesale funding other banks withdraw in the crisis
    # Interbank premium at the crisis peak (26 Nov 2026): the 3-month EURIBOR-EONIA swap spread rose from about 5 bp
    # before August 2007 to about 190-200 bp in October 2008 (ECB Financial Stability Review Dec 2008, Chart 3.2, p. 61;
    # values read off the chart by Claude), so +1.9 pp.
    premium_pp=1.9,
    # Credit losses in the crisis (Jesse, 3 Dec 2026: 'banks lose money in a crisis, so their results move'). A large
    # Dutch bank's bad-debt costs were 48 bp of average lending in 2009 against a long-term average of 21 bp (its 2009
    # annual results release), so the crisis adds about 27 bp of all loans (mortgages + firm loans) a year, scaled by the
    # crisis intensity (I(bk_shape), 1 at the peak). Applied to both banks. Before 26 Nov 2026 the crisis had a loss of 1%
    # of firm loans (unsourced, removed in ef5fd3b); this replaces it with a sourced size.
    # 9 Dec 2026 (Jesse: 'the crisis is fictional, make it bigger'): 0.0027 -> 0.0075, sized so that the crisis takes 4.7 pp
    # off the CET1 ratio with the desk off (shock strength x1), as the EBA 2023 EU-wide stress test's adverse scenario:
    # CET1 depletion of 459 bp, 15.0% -> 10.4% (EBA press release 31 July 2023; ECB: loan losses 4.5 pp of it).
    loss_crisis=0.0075,
    # A funding gap (negative cash) is borrowed from the central bank at its marginal lending facility: the policy rate
    # (here r_mkt) + 1 pp, the ECB corridor of 200 bp around the MRO rate (ECB press releases 8 Oct and 18 Dec 2008; the
    # corridor was 100 bp, i.e. +0.5 pp, from 9 Oct 2008 to 21 Jan 2009). No interbank premium on central-bank money.
    gap_penalty_pp=1.0,
    # Yield curve (feedback round 2 B2, 26 Nov 2026): static, a parallel shift with r_mkt (the short end). Term premia =
    # average spread of the 5-year and 10-year over the 1-year spot rate on the ECB euro-area AAA government yield curve
    # (ECB Data Portal, series YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_1Y/5Y/10Y, business days 6 Sep 2004 - 25 Nov 2026, 5682 days;
    # computed by Claude): +0.44 pp and +1.02 pp. Dutch mortgages are mostly fixed for 10 years, so the mortgage rate is
    # read against the 10-year point (its margin is reported in the metrics). The netlist's rates are unchanged by it.
    # extended to 30 years (Jesse, 26 Nov 2026): same series and window, 2y +0.08, 20y +1.46, 30y +1.51 pp
    tp2=0.0008, tp5=0.0044, tp10=0.0102, tp20=0.0146, tp30=0.0151,
    # Competitor bank (feedback round 2 B3, M. Mendel; Menkveld Fig. 3-10: two banks competing for the same households).
    # Off by default (competitor=0), so the one-bank results stay as they are. When on, the netlist's mortgage debt is the
    # whole market (start M0 + Mc0) and the bank's book is the market minus the competitor's book. New lending is split by
    # a logit on the rate gap; households pay the share-weighted rate. Values: rate 0.3 pp sharper, more wholesale funding, a thinner
    # buffer (README); market share +10% per 0.1 pp at the start (comp_share_per_pp = 1.0) is a DEMO VALUE, Claude's choice,
    # not from Mendel and not sourced (Jesse, 2 Dec 2026); Claude's choices for the sizes (book 25, savings 8, other banks 17, equity 0.62: Tier 1 at the start ~0.82 x the bank's, the ratio of the SOT
    # handoff's Tier 1 14 vs 17). Not calibrated; not tuned to give a story.
    # 9 Dec 2026 (Jesse: 50/50 market; the contact: other big Dutch banks have a similar balance sheet relative to their
    # total): the competitor gets My Bank's balance sheet, total assets 100 (was book 25, savings 8, other banks 17, equity 0.62)
    competitor=0.0, comp_gap_pp=0.3, comp_share_per_pp=1.0, Mc0=31.363, Depc0=66.612, Wc0=24.756, Ec0=8.631,
    # Loyalty (Jesse, 3 Dec 2026: 'people trust their bank; not everybody switches for a cheaper newcomer'). A share
    # comp_loyal of the customers stays with its bank whatever the rate gap: new loans and resets of loyal customers keep
    # the start shares; only the rest choose by the rate gap (s_c). Evidence that most borrowers stay: UK, end of a fixed
    # rate: 47% remortgage with their lender, 19% with a new one, 20% stay on the reversion rate (FCA Occasional Paper 54);
    # over half of those who do not switch say they trust their lender (FCA, 'What do mortgage holders who don't switch
    # have in common?'); Germany: most borrowers stay with their lender when refinancing, paying about 40 bp more
    # (J. Financial Services Research 2018, doi 10.1007/s10693-017-0276-3); incumbency advantage of the home bank
    # (Allen, Clark & Houde 2019, JPE). 0.5 = 'over half trust their lender': DEMO VALUE (Claude's choice).
    comp_loyal=0.5,
    # Rate shock (SOT scenario on the canvas, 26 Nov 2026): shock_scen 0 = none, 1-6 = the six EU RTS 2024/856 scenarios
    # (parallel up/down, steepener, flattener, short up/down; EU sizes), a step at shock_year. It enters the market rates:
    # the short end (3 months) moves r_mkt (reserves, interbank, central bank), the 10-year point the mortgage rate (Dutch
    # mortgages mostly 10-year fixed), and savers compare their rate with the shocked market rate; the savings rate passes
    # on dep_beta of the short shock (0.5, as in the SOT handoff). The ALM desk reacts on top of that.
    shock_scen=0.0, shock_year=3.0, dep_beta=0.5,
    # A parallel move of the whole curve by par_pp (pp) at shock_year, any size (Portfolio lab, coupled valuation; Jesse,
    # 1 Dec 2026). It is added to the SOT shock at every maturity, from par_year (0 = shock_year); 0 by default, so
    # nothing else changes.
    par_pp=0.0, par_year=0.0,
    income_hist=0.0,       # 2: stable at the historical average 1.53%/yr; 1: CBS historical income path (fits CBS house prices better: corr 0.66 vs 0.29); 0: stable, 0% growth (API default: at rest; the website sets 1)

    # Three rates by maturity (Jesse, 26 Nov 2026): savings overnight (u2), firm loans at the 10-year point (u3, new), mortgages
    # at the 30-year point (u1). The firm-loan rate = the mortgage rate - (30y - 10y term premium) at the start (3.70 - 0.49
    # = 3.21%), and each rate follows the rate shock at its own maturity. Claude's pricing choice: same spread, maturity priced.
    # Competitor's own ALM desk (Jesse: 'own desk, more aggressive'): PI on its Tier 1 against its own (thinner) start ratio,
    # moving its mortgage rate; gains 2.5x the bank's spread gains (Claude's choice for 'more aggressive').
    # aggressive = it steers to a thin buffer: a Tier 1 target of 8% (2 pp above the 6% minimum; Claude's choice), so it
    # cuts its rate to grow until its buffer is thin, and a crisis then meets little room.
    comp_desk=1.0, Kp_c=0.5, Ki_c=0.5, comp_t1_target_pct=8.0,
    # its controller choice (11 Dec 2026, Jesse: 'so I can see the difference when both act with a different controller'):
    # comp_desk_nii = 1: one PI on its NII (as My Bank's NII desk, its own gains Kp_nii_c, Ki_nii_c) moves its margin s_c:
    # its mortgage and firm-loan rates + s_c/2, its savings rate - s_c/2; its FTP then has no NSFR loop. Gains: demo values.
    comp_desk_nii=0.0, Kp_nii_c=0.1, Ki_nii_c=0.1,
    # its FTP loop (2 Dec 2026, Jesse: 'its own controller, sharper references, stronger control'): PI on its NSFR with
    # 2.5x My Bank's FTP gains (Claude's choice, the same factor as above). Reference: its start NSFR (a thinner NSFR target
    # makes no sense: with these illustrative balance sheets it starts at 42%, below the 100% minimum; flagged as open)
    Kp_ftp_c=0.125, Ki_ftp_c=0.125,
    # Switching between the banks at rate reset (Jesse, 30 Nov 2026: 'people see better rates and switch'). Before, only new
    # lending (movers) chose a bank by the rate gap, so the existing books hardly moved. Now each year 1/T_fix of every book
    # reaches the end of its fixed-rate period and chooses a bank by the same rate-gap rule (logit share s_c) as new lending.
    # T_fix = 10 years: Dutch mortgages are mostly fixed for 10 years (see the yield-curve note above); Claude's choice to use
    # it as the average time to the next reset. No penalty-free switching in between is modelled.
    T_fix=10.0,
    # Competitor's loans to firms (Jesse, 30 Nov 2026). Its firm book starts at Lfc0 = 10: the same firm-to-mortgage ratio as
    # My Bank (40/100), Claude's choice. Firms split new loans between the banks by the firm-loan rate gap (same logit slope
    # as mortgages); firm loans run 1.3 years, so the book reprices within about a year. Its rate u3c = u1c - 0.49 pp +
    # (move of the 10-yr point - move of the 30-yr point) + its step, the rule of My Bank's u3. To keep its start Tier 1
    # ratio, its start equity scales with the extra risk-weighted assets (firm loans at 100%); the extra assets are funded
    # by other banks (Claude's choices, as the competitor's other sizes).
    comp_Lf0=42.553, comp_rf_pp=0.0,   # 9 Dec 2026: My Bank's firm book (was 10)
    # Rate lab (open/closed-loop rate steps; Jesse, 27 Nov 2026, after the ALM meeting). All 0 by default, so the results
    # above are unchanged. A step of x pp at step_year, added on top of what the desk sets (desk off: the rate is then the
    # start rate + the step, open loop; desk on: the desk reacts to what the step does, closed loop).
    #   step_rm_pp / step_rs_pp / step_rf_pp: my bank's mortgage (u1), savings (u2) and firm-loan (u3) rate
    #   comp_rm_pp: the competitor's mortgage rate (needs competitor = 1)
    #   comp_rs_pp: the competitor's (or, with competitor = 0, other banks') savings rate. Savers treat it as one more
    #   alternative: my deposits move by eta_dep per pp of it, as against the market rate (Drechsler et al. 2017). With the
    #   competitor on, the money my savers move goes to the competitor's deposits (Claude's choice: all of it; with the
    #   competitor off it leaves the model, as for the market rate). Same one-year lag (tau_dep) both ways.
    step_rm_pp=0.0, step_rs_pp=0.0, step_rf_pp=0.0, comp_rm_pp=0.0, comp_rs_pp=0.0, step_year=3.0,
    # Rate build-up (11 Dec 2026, Jesse after the bank contact: the ALCO sets the FTP = risk-free + a funding premium, then
    # the margin; the departments may add their own add-ons). Client rate = risk-free curve at its maturity + the ALCO's
    # funding premium (ftp0 - r_mkt at the start, + alco_ftp_pp) + the ALCO margin (s/2 for loans, -s/2 for savings;
    # + alco_s_pp) + the department add-on (step_rm_pp mortgages, step_rs_pp savings, step_rf_pp firm loans).
    # alco_ftp_pp / alco_s_pp: the ALCO's changes from step_year on (pp); with the desk closed loop, the desk still adds its
    # correction on top. 0 by default.
    alco_ftp_pp=0.0, alco_s_pp=0.0,
    # CEO choices (Jesse, 30 Nov 2026): a change of risk appetite, from step_year (the decision year) on: my Tier 1 and NSFR
    # targets and the competitor's Tier 1 target move by these pp. The desk (closed loop) then steers to the new target.
    ceo_t1_pp=0.0, ceo_nsfr_pp=0.0, ceo_c_t1_pp=0.0,
    # Mortgage portfolio with fixed-rate periods and prepayment (Jesse, 30 Nov 2026, after the ALM department's note on
    # prepayment). A ladder of N_VINT vintages by remaining fixed-rate period (T_fix / N_VINT years each); every vintage keeps
    # its balance and its coupon money (balance x coupon). Interest income = the book's average coupon x book, not today's
    # rate x book. Prepayment hazard per vintage (1/yr): the penalty-free allowance used (pre_free; the allowance itself is
    # 10-20% a year), movers who do not port the loan (theta x (1 - pre_port), theta from the housing model), and the
    # refinancing incentive pre_beta x softplus(coupon - new-loan rate - pre_theta). Prepaid money is lent again at today's
    # rate (the note's assumption), so the book total follows the model as before. DEMO VALUES, Claude's choices, not
    # sourced (Jesse, 30 Nov 2026: 'just go with the unsourced inputs, it is a demo'). fixed_book = 0: income at today's
    # rate x book as before (the ladder is then only reported).
    fixed_book=1.0, pre_free=0.02, pre_port=0.5, pre_beta=1.5, pre_theta=0.005, pre_w=0.002,
    # Allowance and constraints (Jesse, 2 Dec 2026, after Pieter's note). The rate-driven part of prepayment is capped at the
    # penalty-free allowance pre_allow a year: Dutch contracts allow 10-20% of the loan a year without a penalty (Charlier &
    # van Bussel 2003, Real Estate Economics 31(2):165-204; AFM leidraad vergoeding vervroegde aflossing); above it the
    # penalty is the present value of the coupon gap until the reset (AFM: the net-present-value method, at most the
    # lender's loss), which takes away the gain, so above the allowance there is no rate incentive (moving: no penalty).
    # 10% = the lower end. Constrained households: when a household is collateral- or income-constrained, the influence of
    # the prepayment option is less by half (Archer, Ling & McGill 1996, Regional Science and Urban Economics 26:235-261);
    # falling home values block refinancing (Caplin, Freeman & Tracy 1997, JMCB 29(4):496-516). Here the constrained share
    # is the share of loans under water (uw, LTV > 100%, from the LTV distribution): the rate-driven part x (1 - pre_con x uw).
    # Income constraints are not modelled separately (no household income distribution in the model).
    pre_allow=0.10, pre_con=0.5,
    # Prepayment from savings (Jesse, 2 Dec 2026: 'with lots of savings or a bad savings rate people prepay'). The
    # penalty-free part pre_free (2% a year at the start) scales with the households' savings (both banks' deposits over
    # their start) and rises pre_arb per pp that the gap between the mortgage coupon and the savings rate widens (prepaying
    # saves the coupon and loses the savings interest). Direction: Groot & Lejour 2018 (J. Housing Econ. 41:237-250,
    # Dutch micro data 2006-2014): prepayment rose as savings rates fell below fixed mortgage rates, and responds mostly
    # for wealthier households (CPB DP 350: +0.5 pp prepayment probability per 1 pp prepayment value, not significant
    # for households with little financial wealth). Sizes pre_free, pre_arb: DEMO VALUES (Claude's choice). The money
    # comes out of the deposits of the savers' bank; the prepaid loans are lent again at today's rate (the book total
    # stays the housing model's). Income is not linked directly: deposits in this model follow the rates, not income.
    pre_arb=0.5,
    gov_step=0.0, gov_year=5.0,  # government subsidy step (model units) and the year it starts
    # The Government (9 Dec 2026, Jesse: 'tax between income and consumption; the housing market's controller and the CBS
    # inside the government, with the possibility to close the loop'):
    #   Income tax: the government sits on the income port between the firms and the households. The netlist's income is
    #   what households receive after tax, so the firms now pay the gross income (Incomeactual / (1 - tax_inc0)) and
    #   B§Income_tax takes tax_inc0 of it at the port: at rest the households get exactly what they got before. tax_pp moves
    #   the rate from tax_year on (phased in over a quarter). tax_inc0 = 0.30 is a DEMO VALUE (Claude's choice, open: to
    #   source from OECD Taxing Wages, the Dutch average worker's income tax + employee contributions; the OECD site refused
    #   an automated read). It sets only the size of the drawn tax flow; the households' rest is unchanged by it.
    #   Government account: the change of the budget since the start, integrated: (tax - tax at rest) - subsidies paid.
    #   Controller: the thesis's PID on the house price (CBS measures it; drawn only, the controller reads the netlist's price
    #   I(Construction_cost)). gov_loop = 1 closes the loop: B§PID sets the owner-occupier subsidy (N031) from the error
    #   against the start price (the reference, flat). Gains: the thesis's H-infinity PID (1.131, 0.666, 2.839, derivative
    #   filter 12.57 rad/yr), designed on the thesis netlist, not on this bank copy. The subsidy step gov_step stays on top
    #   (in closed loop a disturbance the controller works against).
    #   VAT (9 Dec 2026, Jesse: 'also tax on the consumption'): B§VAT at the consumption port N037, between the households'
    #   L§Consumption and the firms' L14: households pay consumption incl. VAT, the government takes vat/(1+vat) of it, the
    #   firms receive the rest. N037 is held by the firms' sources, so the households' side starts at the same rest.
    #   vat0 = 0.15 is a DEMO VALUE (to source: VAT revenue over household consumption, CBS; statutory 21% and 9%).
    vat0=0.15, vat_pp=0.0, vat_year=5.0,
    # One money unit (9 Dec 2026, Jesse: 'all values of the housing market can be scaled to the banking metrics; the bank is
    # the most important'). one_unit = 1: every money source and constant of the housing netlist is multiplied by one factor,
    # s = the banks' mortgage book / the netlist's debt (0.3136 with My Bank alone), so the netlist's debt starts at My
    # Bank's book and every flow is in the bank's unit (total assets = 100). R, L and C stay: with currents and voltages both
    # x s, every element law holds, so the dynamics are the same (checked: the same percentage changes, see tests).
    # firm_match = 1: the netlist's firm credit (a value Jesse chose, 30 a year) is set to the banks' new firm loans (31.9),
    # so the firms' loan port also carries the bank's numbers.
    one_unit=1.0, firm_match=1.0,
    tax_inc0=0.30, tax_pp=0.0, tax_year=5.0, gov_loop=0.0, gov_kp=1.131, gov_ki=0.666, gov_kd=2.839,
    # Where the owner-occupier subsidy goes (7 Dec 2026, Jesse): the subsidy source sits between R4 (to the households) and
    # R6 (to the investors). imp_split = R6 / (R4 + R6); the thesis netlist has 1.289 / 3.222 = 0.40, so about 40% flows
    # back to the households (consumption jumps) and 60% to the investors. A lower imp_split sends more to the rent flow;
    # R4 + R6 stays 3.222, so the imputed rent at rest is unchanged. Bank copy only.
    imp_split=0.10, tau_sav=10.0,   # imp_split: Jesse 7 Dec 2026, 'too much of the subsidy ends up in stuff, not in the rent flows' (thesis 0.40)
    # shock_gain (7 Dec 2026, Jesse, for the demo: 'the historical shocks are in no proportion to the banks' rate changes'):
    # multiplies the Covid shock and the crisis's credit cut (credit_supply); 1 = the sourced sizes
    shock_gain=1.0,
    # Securities market (9 Dec 2026, Jesse: from his MacroNetwork.asc): households split their savings between the banks'
    # deposits and securities. The branch sits next to the bank on the savings port, so what they buy comes out of the
    # deposits. ALL DEMO VALUES (Claude's choice, units not matched yet, Jesse 9 Dec 2026):
    #   sec_per_pp: extra securities held per pp that securities beat the savings rate (14 = about half a year of savings)
    #   tau_sec:    years to reach that position (the branch's RC time)
    #   sec_yield:  yearly return paid to the households on the extra holdings
    #   sec_crash:  pp the expected return falls at the Covid and crisis peaks (households sell into deposits)
    #   sec_rate_beta: share of a 10-year rate move in the expected return. 0 = equity-like, a fixed expected return, so
    #               a lower savings rate pushes savers into securities ('search for yield', as the MacroNetwork incentive:
    #               lower bond rate -> more into securities); 1 = bond-like, the return moves with the 10-year rate
    sec_rate_beta=0.0,
    #   sec_impact: price index points per unit of extra securities held (buying pushes the price up, selling down)
    #   sec_drop:   price index points lost at the Covid and crisis peaks (demo value; the AEX lost roughly a third in
    #               Feb-Mar 2020, to check against a source before it is used as more than a demo)
    sec_impact=1.0, sec_drop=30.0,
    # sec_crash 2 -> 0 (9 Dec 2026): as a fall of the expected return it made households SELL in the crisis, and the cash
    # they got lifted house prices (+6.6%, then -6% as they bought back). A crash destroys value; it needs the households'
    # base holdings, which the model does not have yet (open). The crisis reaches the market through the rates only;
    # the price index still shows sec_drop.
    sec_on=1.0, sec_per_pp=14.0, tau_sec=2.0, sec_yield=0.04, sec_crash=0.0,
    # Savings into the securities market (10 Dec 2026, Jesse: households, not the bank, move savings to the market; it is
    # the Securities bought pair, no line of its own): what leaves the deposits rises out_per_pp (2% per pp, Claude's
    # choice, OPEN: 10% weakened the DNB rate channel to -12.1%, outside its band) when the market return beats the
    # savings rate (sec_gap); the extra holdings earn sec_yield through B§Securities_return.
    out_per_pp=0.02,
    # Securities-market shock (Jesse, 11 Dec 2026: 'add a shock on the securities market'). Off by default (0%).
    #   sec_shock_pct:  fall of the securities price (%) at sec_shock_year, in a quarter; it then recovers with time
    #                   constant sec_shock_rec years (2, Claude's choice). The size is the user's choice.
    #   sec_H0:   the households' securities holdings at the start, 241.9 bn (DNB, 'Household investments continue to rise
    #             to 242 billion', Q3 2026: listed shares, investment fund units, bonds; no pensions) / 6.686 bn per unit = 36.18
    #   mpc_fin:  households spend 3 cents a year less per euro of financial wealth lost (Guerrieri 2018, ECB WP 2157:
    #             about 3 cents per euro averaged over the largest euro-area economies, financial wealth higher than housing).
    #             It enters the consumption branch as a series source: the households' effort to consume falls by
    #             R12 x (mpc x wealth lost), so consumption falls by about that flow and the money stays at the households.
    #   sec_bank0:     the bank's own securities, 39.2 bn (Interim Report H1 2026, balance sheet) / 6.686 = 5.863
    #   sec_bank_hit:  share of the price fall its securities take (0 by default: mostly high-quality bonds held as liquidity
    #                  buffer, which a stock crash need not hit; Claude's choice, OPEN). The loss is a revaluation through
    #                  equity (OCI): it lowers equity and the cash-and-other bucket, and comes back as prices recover.
    w_follow=0.0,   # see S('W') in desk(): 0 = other funding fixed (cash balances), 1 = it follows the funding need
    #   sec_flight_pp (11 Dec 2026, Jesse: 'just up the voltage'): the crash raises the voltage of B§Securities_incentive,
    #             the market's effort on the households' securities port, by k x sec_flight_pp x the fall: as if the
    #             expected return dropped sec_flight_pp pp at a 100% fall (households sell; the money returns to their node).
    #             3 pp per 100%: DEMO VALUE (Claude's choice, no source; DNB has no household-only trading data for March 2020).
    sec_shock_pct=0.0, sec_shock_year=5.0, sec_shock_rec=2.0, sec_H0=36.18, mpc_fin=0.03, sec_bank0=5.863, sec_bank_hit=0.0, sec_flight_pp=3.0,
    # Mortgage interest deduction (hypotheekrenteaftrek, Jesse 7 Dec 2026: 'frame the subsidy step as the deduction going up
    # or down, and see what happens in the bank books'). hra_pp = change of the deduction rate (pp) from hra_year on, phased
    # in over hra_ramp years. The deduction lowers what households pay after tax: net rate = coupon x (1 - deduction rate),
    # so a change of hra_pp moves the households' net rate by -hra_pp/100 x coupon (the bank's coupon is unchanged). It
    # enters where the households' rate enters: the netlist's rate channel (house prices) and the borrowing room (LTI,
    # annuity; Nibud's woonquote norms count the deduction). Real path: the maximum rate fell from 52% (2013) to 37.05%
    # (2023), 0.5 pp a year from 2014 and 3 pp a year from 2020 (Belastingdienst / Staatsblad). 0 = off.
    hra_pp=0.0, hra_year=5.0, hra_ramp=1.0,
    # Firm loans (24 Nov 2026): a short stock fed by the netlist's firm-loan port I8 (30 a year), repaid in Lf0/30 years;
    # firms borrow eta_firm less per pp the loan rate is above its start; the loan interest B5 floats with the loan rate.
    # Production in the Firms agent (9 Dec 2026, after Menkveld 2025, §2-3-4: a production function Y = F(K), K the integral
    # of the firms' investment). Jesse: production drives the firms' goods supply and their borrowing, not income.
    #   Capital: the loans port no longer ends in ground; the loans charge C§Capital through L§F_loans, with the firms' own
    #   retained profits (B§Retained_profits, moving with their sales); R§Depreciation drains it at delta a year.
    #   prod_fn: 0 = off (production fixed, as before); 1 = basic Solow y = k^alpha; 2 = Solow with technology growth
    #   y = k^alpha (E)^(1-alpha), E growing prod_g a year; 3 = AK, y = k. k = capital / its start. y scales the goods supply
    #   (B11) and the firms' loan demand.
    #   prod_alpha 1/3: capital share, Mankiw's textbook value (Menkveld cites Mankiw); a Dutch labour income share is to check.
    #   prod_delta 4%: depreciation a year, DEMO VALUE to source (e.g. Penn World Table 'delta' for the Netherlands).
    #   ret0 40: retained profits invested at the start (model units a year), SUGGESTED (Claude): total investment
    #   (loans 30 + 40) = 19% of gross income (370), the Dutch investment share (CEIC from CBS, gross capital formation 19.1% of
    #   GDP, Dec 2023; to check against CBS 85871ENG). So 57% of investment is internally financed: Dutch corporations save
    #   more than they invest (DNB 2019, 'Unravelling the savings surplus of Dutch corporations').
    #   prod_g 1.53%: technology growth = the income path's average growth (CBS).
    prod_fn=1.0, prod_alpha=1 / 3, prod_delta=0.04, ret0=40.0, prod_g=0.0153,
    firm_new0=31.915, eta_firm=0.10,   # 9 Dec 2026: 0.75 x Lf0, the same turnover (1.33 years) as before (30 on 40)
    # Credit supply (26 Nov 2026): new firm lending falls by credit_supply % per 1% of funding (savings + deposits of
    # other banks) the bank has lost. 0.6: Khwaja & Mian (2008), AER 98(4):1413-1442, within-firm estimate for Pakistan
    # after the 1998 nuclear tests (a 1% larger liquidity drop at a bank -> 0.6% less lending to the same firm). Applied
    # here to a Dutch bank, which is an assumption. Iyer et al. (2014, RFS 27(1):347-372) find the same direction for
    # Portugal 2007-08 (banks that relied more on interbank funding cut firm credit more). Applied to the flow of new
    # loans; with a firm-book turnover of Lf0/firm_new0 = 1.3 years the stock follows within about that time.
    credit_supply=0.6,
    # Credit conditions -> house prices (26 Nov 2026). In the netlist mortgages enter the households' housing node only as
    # the net flow, so a permanent cut in lending lowers the book but not the price (measured: book -8%, price 0%).
    # Target: DNB Occasional Studies 13-2 (Verbruggen et al. 2015, p. 8-9): lowering the LTV limit to 90% gives mortgage
    # debt almost -6% and house prices -4 to -5% in the long run (3.5-4% after five years), so ~0.75% price per 1% debt.
    # k_credit (model units of the price current per unit of the lending-supply factor) is set so that a permanent cut
    # in lending supply gives that ratio after 15 years with rates frozen (calibrated by Claude 26 Nov 2026; 90 gives 0.64, 130 gives 0.81).
    k_credit=110.0,  # 10% permanent supply cut: book -10.7%, price -7.9% after 23 years (ratio 0.74)
    # NSFR (Basel III, BCBS 2014): available stable funding factors: capital 100%, less stable retail deposits 90% (stable
    # 95% gives the same results), funding from financial institutions with less than six months to maturity 0% (the
    # interbank funding that ran in 2008 was short-term; Jesse 24 Nov 2026); required stable funding factors: residential
    # mortgages 65%, loans to firms under one year 50%, cash 0%. Check against the BCBS text.
    # asf_w (9 Dec 2026): 0 -> 0.5. The 100/100 balance sheet puts debt securities in issue (118.2 of the 165.5 bn other
    # funding, 71%) into W; Basel gives 100% ASF to funding with a residual maturity of a year or more and 0% to funding
    # from financial institutions under six months. The report gives no maturity split, so 0.5 is CLAUDE'S CHOICE (open:
    # ask the bank's ALM contact for the share of long-term funding). With 0 the run on wholesale funding was invisible to
    # the NSFR, so the desk lowered its rates in the crisis (lending fell, RSF fell, the NSFR rose).
    asf_dep=0.90, asf_w=0.5, rsf_m=0.65, rsf_f=0.50,
    # Risk weights (24 Nov 2026, sources checked): mortgages: DNB minimum risk weight (Art. 458 CRR, in force 2022-2024;
    # EBA-Op-2020-03 par. 10-11, ESRB notification 11 Oct 2022): 12% on the part of each loan up to 55% of the home's
    # value, 45% on the rest; the floor is the exposure-weighted average over the portfolio and binds, since IRB banks'
    # own average was ~11% (EBA-Op-2020-03 par. 15). Applied over the model's own loan-LTV spread (sigma_ltv, the same
    # lognormal as the underwater share). Firm loans: 100%, unrated corporate exposures (Basel CRE20.43).
    # 9 Dec 2026: 0.729, calibrated so that RWA starts at the report's 253.8 bn (37.95 of 100; p. 38, which also covers
    # market and operational risk) with the DNB mortgage floor above (was 100%, Basel CRE20.43 for unrated corporates)
    rw_firm=0.729,
    covid_scale=1.0,       # the housing netlist's own Covid shock at the firms (x1 as in the main model, year 24)
    hist_subsidy=0.0,      # historical owner-occupied subsidy path of the main model (x1; 0 switches it off), 24 Nov 2026; 9 Dec 2026: off by default (Jesse: no historical case in the ALM model)
)
P_START = 90.64  # house price at the equilibrium start (I(Construction_cost)) without the historical subsidy
P_PER_SUBSIDY = 14.545  # start price rises linearly with the historical subsidy scale (7 Dec 2026: refitted for imp_split 0.10, index 100.00 at x1; was 12.2516)


SEC_R = 15.0   # securities branch resistance: the same as the savings branch R18 (Claude's choice)


def sec_C(b: dict) -> float:
    """Capacitor of the securities branch: R*C = tau_sec years."""
    return b["tau_sec"] * YR / SEC_R


def equilibrium(b: dict) -> dict:
    """Start values so that the book, deposits and equity are at rest at t = 0."""
    l0 = -b["soft"] * np.logaddexp(-b["ltv_cap"] / b["soft"], -b["lti0"] / b["soft"])
    V0 = b["M0"] * (b["theta0"] + 1 / b["T_amort"]) / (b["theta0"] * l0)
    for _ in range(60):
        uw = norm.cdf((np.log(b["M0"] / V0) - b["sigma_ltv"] ** 2 / 2) / b["sigma_ltv"])
        th = b["theta0"] * (1 - b["uw_mobility"] * uw)
        V0 = b["M0"] * (th + 1 / b["T_amort"]) / (th * l0)
    ltv0 = b["M0"] / V0
    uw0 = float(norm.cdf((np.log(ltv0) - b["sigma_ltv"] ** 2 / 2) / b["sigma_ltv"]))
    rm0, rs0 = b["ftp0"] + b["s0"] / 2, b["ftp0"] - b["s0"] / 2
    rf0 = rm0 + b.get("tp10", 0.0102) - b.get("tp30", 0.0151) + b.get("firm_margin", 0.0)   # firm-loan rate: the 10-year point + margin
    cash0 = b["Dep0"] + b["E0"] + b["W0"] - b["M0"] - b["Lf0"]
    nii0 = rm0 * b["M0"] + rf0 * b["Lf0"] + b["cash_yield"] * b["r_mkt"] * cash0 - rs0 * b["Dep0"] - (b["r_mkt"] + b["w_prem"]) * b["W0"]
    rwm0 = rw_mortgage(ltv0, b)
    asf0 = b["asf_dep"] * b["Dep0"] + b["E0"] + b["asf_w"] * b["W0"]
    rsf_l0 = b["rsf_m"] * b["M0"] + b["rsf_f"] * b["Lf0"]
    rsf_x = max(asf0 / (b["nsfr_start_pct"] / 100) - rsf_l0, 0.0) if b["nsfr_start_pct"] > 0 else 0.0
    nsfr0 = asf0 / (rsf_l0 + rsf_x)
    # expected loss on the firm book at rest: loss_ttc of all loans minus the mortgage part (loss_uw x underwater share)
    lf_loss = max(b["loss_ttc"] * (b["M0"] + b["Lf0"]) - b["loss_uw"] * uw0 * b["M0"], 0.0) / b["Lf0"] if b["Lf0"] > 0 else 0.0
    # net profit at rest: (1 - tax) x ((1 - cost/income) x (NII + other income) - expected losses); paid out at rest
    profit0 = (1 - b["tax_rate"]) * ((1 - b["cost_income"]) * (nii0 + b["other_income"]) - b["loss_uw"] * uw0 * b["M0"] - lf_loss * b["Lf0"])
    return dict(V0=V0, ltv0=ltv0, uw0=uw0, rm0=rm0, rs0=rs0, rf0=rf0, pay0=profit0, nii_start=nii0, rsf_x=rsf_x, lf_loss=lf_loss,
                T_firm=b["Lf0"] / b["firm_new0"], nsfr_ref=nsfr0,
                rw_m0=rwm0, t1_ref=b["cet1_share"] * b["E0"] / (b["M0"] * rwm0 + b["rw_firm"] * b["Lf0"]), ltf_ref=(b["M0"] + b["Lf0"]) / (b["Dep0"] + b["W0"]))


def rw_mortgage(ltv: float, b: dict) -> float:
    """DNB minimum risk weight of the mortgage book: exposure-weighted average over loans with LTV_i = ltv*exp(sZ - s^2/2)."""
    sg, k = b["sigma_ltv"], b["ltv_split"]
    d1 = (np.log(ltv / k) + sg ** 2 / 2) / sg
    return float(b["rw_lo"] + (b["rw_hi"] - b["rw_lo"]) * (norm.cdf(d1) - k / ltv * norm.cdf(d1 - sg)))




def crisis_loss(b: dict) -> float:
    """The crisis credit-loss rate, only when the crisis is on (funding cut or premium): the crisis clock I(bk_shape) runs
    in every run, so without this the calm runs lost money in the crisis years (3 Dec 2026)."""
    return float(b.get("loss_crisis", 0.0)) if (b.get("funding_cut", 0) > 0 or b.get("premium_pp", 0) > 0) else 0.0


def _ladder(b: dict, e: dict, g, S, x: str = "") -> list[str]:
    """Netlist rows of My Bank's mortgage portfolio (see fixed_book in BANK_DEFAULTS). Vintage 1 = newest (T_fix left),
    vintage N = next to reset. Per vintage two capacitors: balance B_i and coupon money Q_i = B_i x coupon_i.
      dB_1 = F + sum_j k_j B_j + a B_N - (a + k_1) B_1        (new + relent prepayments + resets, at today's rate rm)
      dB_i = a B_(i-1) - (a + k_i) B_i                          (ageing at a = N / T_fix per year)
      dQ_1 = rm (F + sum_j k_j B_j + a B_N) - (a + k_1) Q_1,   dQ_i = a Q_(i-1) - (a + k_i) Q_i
    F = the net flow of the book (the market's debt flow - the competitor's), so sum B_i follows the book.
    When the inflow v = F + sum_j k_j B_j + a B_N is negative (the book shrinks faster than money comes back, e.g. customers
    leave for the competitor), the outflow -v leaves every vintage pro rata at its own coupon (Jesse, 2 Dec 2026: before,
    it left the newest vintage at today's rate, which pushed that vintage's coupon down after a rate rise).
    x = "c": the competitor's ladder (Jesse, 2 Dec 2026), F = its own book flow, new loans at its rate rmc."""
    B0, k0 = vintages_at_rest(b, e)
    if x: B0 = B0 * b["Mc0"] / b["M0"] * b["competitor"]   # same shape, its size (zero when it is off)
    else: e["vint0"], e["k_pre0"] = B0, k0
    a = N_VINT / b["T_fix"]
    rate = "I(bk_rmc)" if x else "I(bk_rm)"
    n = lambda base, i="": f"{base}{x}{i}"                 # node names: B1 / Bc1, cpn / cpnc, ...
    I = lambda base, i="": f"I(bk_{base}{x}{i})"
    rows = [S(n("Fbook"), "I(Comp_flow)" if x else f"I(bk_theta)*I(bk_V)*I(bk_lnew)*I(bk_lsfm)-I(bk_theta)*I(bk_D)-I(bk_D)/{b['T_amort']!r}-I(Comp_flow)")]
    if not x:
        dep0 = b["Dep0"] + b["Depc0"] * b["competitor"]
        rows += [S("psav", f"min({b['pre_allow']!r},max(0,{g('pre_free')}*(I(bk_Dep)+I(bk_Depc))/{dep0!r}*(1+{g('pre_arb')}*100*(I(bk_rmavg)-I(bk_rs)-{e['rm0'] - e['rs0']!r}))))"),   # from savings
                 S("kbase", f"{1 / b['T_amort']!r}+I(bk_psav)+I(bk_theta)*{1 - b['pre_port']!r}")]   # amortisation + from savings + movers
    for i in range(1, N_VINT + 1):
        rows += [S(n("cp", i), f"{I('Q', i)}/max({I('B', i)},1e-6)"),
                 # refinancing: the rate incentive, capped at the penalty-free allowance, halved for the share under water
                 S(n("lr", i), f"(1-{g('pre_con')}*I(bk_uw))*min(max({b['pre_allow']!r}-I(bk_psav),0),{g('pre_beta')}*{g('pre_w')}*ln(1+exp(({I('cp', i)}-I(bk_rnew)-{g('pre_theta')})/{g('pre_w')})))"),
                 S(n("k", i), f"I(bk_kbase)+{I('lr', i)}")]
    relend = "+".join(f"{I('k', i)}*{I('B', i)}" for i in range(1, N_VINT + 1))
    sB = "+".join(I("B", i) for i in range(1, N_VINT + 1))
    sQ = "+".join(I("Q", i) for i in range(1, N_VINT + 1))
    rows += [S(n("vin"), f"{I('Fbook')}+{relend}+{a!r}*{I('B', N_VINT)}"),              # into the newest vintage (balance)
             S(n("vinp"), f"max({I('vin')},0)"),                                        # money in: the newest vintage
             S(n("vout"), f"max(-{I('vin')},0)/max({sB},1e-6)"),                       # money out: all vintages pro rata (1/yr)
             S(n("vinq"), f"{rate}*{I('vinp')}")]                                      # ... in at today's rate
    for i in range(1, N_VINT + 1):
        inB = I("vinp") if i == 1 else f"{a!r}*{I('B', i - 1)}"
        inQ = I("vinq") if i == 1 else f"{a!r}*{I('Q', i - 1)}"
        rows += [S(n("B", i), f"{float(B0[i - 1])!r}+idt({inB}-({a!r}+{I('k', i)}+{I('vout')})*{I('B', i)})/{YR}"),
                 S(n("Q", i), f"{float(B0[i - 1] * e['rm0'])!r}+idt({inQ}-({a!r}+{I('k', i)}+{I('vout')})*{I('Q', i)})/{YR}")]
    rows += [S(n("cpn"), f"({sQ})/max({sB},1e-6)"),                                    # the book's average coupon
             S(n("rmb"), f"{g('fixed_book')}*{I('cpn')}+(1-{g('fixed_book')})*{rate}"),  # rate earned on the book
             S(n("refi"), "+".join(f"{I('lr', i)}*{I('B', i)}" for i in range(1, N_VINT + 1))),   # refinancing prepayments (per year)
             # first-order carry (Pieter's note): every prepaid unit (from savings, refinancing, movers) is lent again at
             # today's rate, so the income lost per year = prepaid a year x (old coupon - today's rate); was refinancing only
             S(n("carry"), "-(" + "+".join(f"({I('k', i)}-{1 / b['T_amort']!r})*{I('B', i)}*({I('cp', i)}-{rate})" for i in range(1, N_VINT + 1)) + ")")]  # income lost per year
    return rows


def vintages_at_rest(b: dict, e: dict) -> tuple[np.ndarray, float]:
    """Start balances of the ladder: at rest with every coupon at the start rate (geometric: each vintage loses k per year)."""
    th0 = b["theta0"] * (1 - b["uw_mobility"] * e["uw0"])
    k0 = float(1 / b["T_amort"] + prepay_hazard(e["rm0"], e["rmavg0"], b, th0, e["uw0"]))
    a = N_VINT / b["T_fix"]                       # ageing rate: 1 / years per vintage
    rho = a / (a + k0)
    w = rho ** np.arange(N_VINT)
    return b["M0"] * w / w.sum(), k0


def _phi(x: str) -> str:
    """Normal CDF; ngspice B-sources have no erf (tanh approximation, error < 2e-4). The cube is written as a product:
    ngspice evaluates a**3 as |a|**3 for negative a, which put the underwater share at 19.1% instead of 17.4%."""
    return f"(0.5*(1+tanh(0.7978845608*(({x})+0.044715*({x})*({x})*({x})))))"


def _annuity(r: str) -> str:
    return f"((1-(1+({r}))**(-30))/({r}))"


SHOCK_SCEN = ["none", "parallel_up", "parallel_down", "steepener", "flattener", "short_up", "short_down"]


def rate_shock(b: dict, T: float) -> float:
    """dR (decimal) at maturity T of the selected SOT scenario, EU sizes (0 when none)."""
    from .sot import SIZES, shock
    k = int(round(b.get("shock_scen", 0)))
    return 0.0 if k <= 0 else float(shock(SHOCK_SCEN[k], np.array([T]), SIZES["EU RTS 2024/856"])[0])


def desk(b: dict, alm_on: bool, housing_feedback: bool) -> tuple[list[str], dict]:
    e = equilibrium(b)
    on_c = b["competitor"] > 0
    if on_c:  # the market's debt starts at M0 + Mc0: house values scale with it (same LTV); the bank's own ratios are unchanged
        e["V0"] = equilibrium({**b, "M0": b["M0"] + b["Mc0"]})["V0"]
    c0 = b["Mc0"] / (b["M0"] + b["Mc0"]) if on_c else 0.5
    e["c0"] = c0
    e["a0"] = float(np.log(c0 / (1 - c0)))                       # logit: share c0 at equal rates
    e["beta"] = b["comp_share_per_pp"] / (c0 * (1 - c0))         # slope at the start: comp_share_per_pp share per pp
    s_u = b.get("_s", 1.0)                                         # the one-unit factor (1: the netlist in its own units)
    e["s_u"] = s_u
    e["kD"] = (b["M0"] + (b["Mc0"] if on_c else 0.0)) / 100.0 / s_u   # bank units per netlist debt unit (1 in one unit)
    rwc0 = rw_mortgage(e["ltv0"], b)
    # its firm book (comp_Lf0): start equity scaled to keep the start Tier 1, the extra assets funded by other banks
    Lfc0 = b["comp_Lf0"] if on_c else 0.0
    e["Lfc0"] = Lfc0
    e["Ec0e"], e["Wc0e"] = b["Ec0"], b["Wc0"]   # 9 Dec 2026: its whole balance sheet is given (was: equity scaled up for its firm book)
    cf0 = Lfc0 / (b["Lf0"] + Lfc0) if on_c else 0.5
    e["cf0"] = cf0 if on_c else 0.0
    if 0 < cf0 < 1: e["a0f"] = float(np.log(cf0 / (1 - cf0))); e["betaf"] = b["comp_share_per_pp"] / (cf0 * (1 - cf0))
    else: e["a0f"], e["betaf"] = -50.0, 0.0                      # no firm book: it takes no firm loans
    e["kF"] = (b["Lf0"] + Lfc0) / b["Lf0"]                     # the market's new firm loans per unit of My Bank's
    e["kFn"] = (b["Lf0"] + Lfc0) / 40.0 / s_u                   # bank units per unit of the netlist's firm-credit port (its stock 40, new loans 30 a year)
    if s_u != 1.0 and b.get("firm_match", 0) > 0: e["kFn"] = 1.0  # the port carries the banks' new firm loans
    # the competitor's own (thin) Tier 1 target; 0 = hold its start ratio (rate lab: the competitor at rest until a step)
    e["t1c_ref"] = b["comp_t1_target_pct"] / 100 if b["comp_t1_target_pct"] > 0 else b["cet1_share"] * e["Ec0e"] / (rwc0 * b["Mc0"] + b["rw_firm"] * Lfc0)
    # its payout: as my bank's (pay0 x its equity / E0); with the Tier 1 target 0 (rate lab) its start profit instead, so
    # that it is at rest until a step (Claude's choice; with pay0 its desk grew its share from 20% to 41% without any step)
    e["payc"] = e["pay0"]
    # its NSFR at the start: the reference of its FTP loop (its Treasury holds its start ratio, as My Bank's does)
    e["nsfrc_ref"] = ((b["asf_dep"] * b["Depc0"] + e["Ec0e"] + b["asf_w"] * e["Wc0e"]) / (b["rsf_m"] * b["Mc0"] + b["rsf_f"] * Lfc0 + e["rsf_x"])) if on_c else 1.0
    e["niic0"] = 0.0
    if on_c:   # its start NII (the NII desk's reference); payc only for the rate lab's target 0
        rmc0, cashc0 = e["rm0"] - b["comp_gap_pp"] / 100, b["Depc0"] + e["Ec0e"] + e["Wc0e"] - b["Mc0"] - Lfc0
        niic0 = (rmc0 * b["Mc0"] + (rmc0 + e["rf0"] - e["rm0"]) * Lfc0 + b["cash_yield"] * b["r_mkt"] * cashc0 - b["gap_penalty_pp"] / 100 * max(-cashc0, 0) - e["rs0"] * b["Depc0"]
                 - (b["r_mkt"] + b["w_prem"]) * e["Wc0e"])
        e["niic0"] = niic0
        if b["comp_t1_target_pct"] <= 0:
            e["payc"] = (1 - b["tax_rate"]) * ((1 - b["cost_income"]) * (niic0 + b["other_income"]) - b["loss_uw"] * e["uw0"] * b["Mc0"] - e["lf_loss"] * Lfc0) * b["E0"] / e["Ec0e"]
    e["rmavg0"] = e["rm0"] - (b["comp_gap_pp"] / 100 * c0 if on_c else 0.0)
    e["nii0"] = e["nii_start"]   # start NII (9 Dec 2026: pay0 is now the start net profit, after costs and tax)
    v = {**b, **e}
    g = lambda k: repr(float(v[k]))
    on, fb = ("1" if alm_on else "0"), ("1" if housing_feedback else "0")
    S = lambda name, expr: f"B§bk_{name} 0 0 I={expr}"
    D1 = f"((ln(I(bk_ltv)/{g('ltv_split')})+{v['sigma_ltv'] ** 2 / 2!r})/{g('sigma_ltv')})"
    ts = T0 + YR * b["shock_year"]
    tp = T0 + YR * (b["par_year"] if b["par_year"] > 0 else b["shock_year"])   # the parallel move par_pp
    tl = T0 + YR * b["step_year"]
    # rate-lab / CEO step (decimal) from step_year on, phased in over a quarter (30 Nov 2026): an ideal jump of a rate made the
    # interest currents jump, and a current jump through the netlist's inductors gave voltage spikes (V = L di/dt) on the
    # firm-credit port (-124 on the loan-interest effort). Claude's choice: rates reach borrowers within about three months.
    lab = lambda k: f"{v[k] / 100!r}*min(max((time-{tl!r})/{0.25 * YR!r},0),1)"
    rows = [
        S("hra", f"{b['hra_pp'] / 100!r}*min(max((time-{T0 + YR * b['hra_year']!r})/{max(b['hra_ramp'], 0.05) * YR!r},0),1)"),   # change of the deduction rate (decimal)
        # the same change as the price channel sees it: like a change of the new-loan rate, it reaches the book-average rate that
        # drives the netlist's rate channel only as loans reprice (measured 7 Dec 2026: the book coupon moves 10% of a rate shock
        # a year, half after 5 years). A first-order lag with the same half-time (5 yr, tau = 5/ln 2 = 7.2 yr; a linear ramp gave
        # a kink in the price when it ended). So 1 pp lower net rate via the deduction moves the price about as 1 pp via the
        # mortgage rate (DNB 2023: prices follow borrowing capacity, elasticity ~1, and the deduction enters borrowing capacity
        # as the rate does). The households' own cash flow on existing loans is not in the model.
        S("hra_p", f"idt((I(bk_hra)-I(bk_hra_p))/{5.0 / math.log(2) * YR!r})"),
        S("dsh", f"{rate_shock(b, 0.25)!r}*u(time-{ts!r})+{b['par_pp'] / 100!r}*u(time-{tp!r})"),                # rate shock: short end (3 months)
        S("dlg", f"{rate_shock(b, 30.0)!r}*u(time-{ts!r})+{b['par_pp'] / 100!r}*u(time-{tp!r})"),                # rate shock: 30-year point (mortgages)
        S("d10", f"{rate_shock(b, 10.0)!r}*u(time-{ts!r})+{b['par_pp'] / 100!r}*u(time-{tp!r})"),                # rate shock: 10-year point (firm loans)
        # ---- Financial sector: it sets the risk-free curve (Jesse, 27 Nov 2026). The curve is the effort of the interbank
        # bus; My Bank and the competitor see the rates only through their interbank port.
        S("rmk", f"{g('r_mkt')}+I(bk_dsh)"),                                  # risk-free rate, short end (3 months)
        S("rfr10", f"{v['r_mkt'] + v['tp10']!r}+I(bk_d10)"),                # risk-free rate, 10 years
        S("rfr30", f"{v['r_mkt'] + v['tp30']!r}+I(bk_dlg)"),                # risk-free rate, 30 years
        S("shape", "min((30-I(Crisis_timing))/20,1)"),                          # crisis timing (0..1) at the other banks
        # funding from other banks. w_follow (11 Dec 2026, Jesse: 'less loans and savings, why do reserves rise?'): 0 = held at
        # W0, so cash is the balancing item; 1 = Treasury borrows what the loans need beyond the deposits (and repays it
        # when loans shrink), so the cash buffer stays at its start level (as the competitor's other funding already does)
        S("W", f"max({g('W0')}+{g('w_follow')}*(I(bk_M)-{g('M0')}+I(bk_Lf)-{g('Lf0')}-(I(bk_Dep)-{g('Dep0')})),0)*(1-{g('funding_cut')}*I(bk_shape))"),
        S("P", f"I(Construction_cost)/{(P_START + P_PER_SUBSIDY * b['hist_subsidy']) * e['s_u']!r}"),  # price index, 1 at the start
        # the market's mortgage debt (both banks), in bank units: the netlist's debt stays an index that starts at 100, so
        # the housing netlist starts at rest with or without the competitor (B3)
        S("D", f"I(Mortgage_debt)*{e['kD']!r}"),
        S("M", "I(bk_D)-I(bk_Mc)"),                                          # the bank's own book
        # new firm loans (30 Nov 2026, two banks): the market's demand follows the average firm-loan rate; firms split it by
        # the rate gap (s_f, logit as for mortgages). Without the competitor s_f = 0 and this is My Bank's old firm-loan source.
        S("sf", f"{g('competitor')}/(1+exp(-({e['a0f']!r}+{e['betaf']!r}*100*(I(bk_rf)-I(bk_rfc)))))"),
        # firms are loyal too (3 Dec 2026): the same loyal share as for mortgages keeps the start shares, the rest chooses by
        # the gap (relationship banking: firms keep their house bank for years, Ongena & Smith 2001, J. Financial Economics
        # 61:449-475; incumbency advantage, Allen, Clark & Houde 2019). comp_loyal is a DEMO VALUE (Claude's choice).
        S("sfe", f"{g('competitor')}*({g('comp_loyal')}*{e['cf0']!r}+(1-{g('comp_loyal')})*I(bk_sf))"),
        # firms borrow in proportion to their sales (7 Dec 2026, for the demo: Covid must reach the banks' firm lending): the
        # consumption the netlist's households pay the firms, against its start; 1:1 is Claude's choice
        S("cons0", f"idt(I(Consumption)*(u(time-{T0!r})-u(time-{T0 + 0.5!r})))/max(idt(u(time-{T0!r})-u(time-{T0 + 0.5!r})),1e-9)"),
        S("frev", f"1+u(time-{T0 + 0.5!r})*(I(Consumption)/max(I(bk_cons0),1e-6)-1)"),
        # production (see prod_fn): k = capital / its start (held over years 0-0.5), y = the production index
        S("kcap0", "idt(V(NCAP)*I(bk_w0))/max(idt(I(bk_w0)),1e-9)"),
        S("kcap", f"1+u(time-{T0 + 0.5!r})*(V(NCAP)/max(I(bk_kcap0),1e-9)-1)"),
        S("y", {0: "1", 1: f"max(I(bk_kcap),1e-6)**{g('prod_alpha')}", 3: "max(I(bk_kcap),0)",
                2: f"max(I(bk_kcap),1e-6)**{g('prod_alpha')}*exp((1-{g('prod_alpha')})*{g('prod_g')}*max(time-{T0!r},0)/{YR})"}[int(round(b['prod_fn']))]),
        S("fdem", f"max(1-{fb}*{g('eta_firm')}*((1-I(bk_sfe))*I(bk_rf)+I(bk_sfe)*I(bk_rfc)-{e['rf0']!r})*100,0.2)*max(I(bk_frev),0.2)*I(bk_y)"),   # x y: firms borrow with their production
        S("fl_me", f"{v['firm_new0'] * e['kF']!r}*(1-I(bk_sfe))*I(bk_lsf)*I(bk_fdem)"),
        S("fl_c", f"{v['firm_new0'] * e['kF']!r}*I(bk_sfe)*I(bk_lsfc)*I(bk_fdem)"),
        "B§Firm_book_flow 0 0 I=I(bk_fl_me)-I(Firm_repayment)",                    # drawn: Net firm lending
        S("Lf", f"{g('Lf0')}+idt(I(Firm_book_flow))/{YR}"),                 # drawn: Firm loans (capacitor)
        f"B§Firm_repayment 0 0 I=I(bk_Lf)/{g('T_firm')}",                    # short: repaid in T_firm years
        S("V", f"{g('V0')}*I(bk_P)"),
        S("ltv", "I(bk_D)/I(bk_V)"),                                         # households' LTV: the market's debt over the home value
        S("uw", _phi(f"(ln(I(bk_ltv))-{v['sigma_ltv'] ** 2 / 2!r})/{g('sigma_ltv')}")),
        # DNB mortgage risk weight (see BANK_DEFAULTS): 12% + 33% x expected share of each loan above 55% LTV
        # DNB mortgage risk weight (see BANK_DEFAULTS): 12% + 33% x (Phi(d1) - 0.55/LTV x Phi(d1 - s)), written inline
        # (separate d1/LTV nodes made the ngspice operating point fail)
        S("rw_m", f"{g('rw_lo')}+({g('rw_hi')}-{g('rw_lo')})*({_phi(D1)}-{g('ltv_split')}/I(bk_ltv)*{_phi(D1 + '-' + g('sigma_ltv'))})"),
        S("rwa", f"I(bk_M)*I(bk_rw_m)+{g('rw_firm')}*I(bk_Lf)"),
        S("t1", f"{g('cet1_share')}*I(bk_E)/I(bk_rwa)"),   # CET1 ratio: the CET1 share of equity / RWA
        S("ltf", "(I(bk_M)+I(bk_Lf))/(I(bk_Dep)+I(bk_W))"),  # loan-to-deposit (Menkveld eq. 3-1); deposits incl. those of other banks
        S("ltf_err", f"I(bk_ltf)-{g('ltf_ref')}"),
        # NSFR = available / required stable funding (Menkveld eq. 3-3); the FTP loop tracks it (target - measured)
        S("asf", f"{g('asf_dep')}*I(bk_Dep)+I(bk_E)+{g('asf_w')}*I(bk_W)"),   # available stable funding: liabilities x ASF factors
        S("rsf", f"{g('rsf_m')}*I(bk_M)+{g('rsf_f')}*I(bk_Lf)+{g('rsf_x')}"),               # required stable funding: assets x RSF factors
        S("nsfr", "I(bk_asf)/I(bk_rsf)"),
        S("nsfr_err", f"{g('nsfr_ref')}+{lab('ceo_nsfr_pp')}-I(bk_nsfr)"),   # target: ALCO start value + the CEO's change
        S("t1_err", f"{g('t1_ref')}+{lab('ceo_t1_pp')}-I(bk_t1)"),
        # FTP floored at the risk-free short rate (9 Dec 2026; the floor on the desk's part, so the curve's move adds on top
        # and ftp_on >= the shifted short rate): below it the bank earns more on reserves at the central bank
        # than on lending its funding out (with a large credit cut the NSFR loop drove the FTP below zero)
        *([S("ftp", f"max({g('ftp0')}+{lab('alco_ftp_pp')}+{on}*({g('Kp_ftp')}*I(bk_nsfr_err)+{g('Ki_ftp')}*idt(I(bk_nsfr_err))/{YR}),{g('r_mkt')})"),
           S("s", f"{g('s0')}+{lab('alco_s_pp')}+{on}*({g('Kp_s')}*I(bk_t1_err)+{g('Ki_s')}*idt(I(bk_t1_err))/{YR})")] if not b["desk_nii"] else [
           # NII desk (see desk_nii in BANK_DEFAULTS): the NII target, raised while Tier 1 is below its floor
           S("nii_ref", f"{e['nii0']!r}*(1+{lab('alco_nii_pct')})"),   # the ALCO's NII target
           S("nii_err", f"(I(bk_nii_ref)-I(bk_nii))/{e['nii0']!r}"),
           # hard constraints (switching / override control, see Kh_t1, Kh_nsfr): shortfalls below the floors (0 above them)
           S("t1_short", f"max({b['t1_floor_pct'] / 100!r}-I(bk_t1),0)"),
           S("nsfr_short", f"max({b['nsfr_floor_pct'] / 100!r}-I(bk_nsfr),0)"),
           S("ftp", f"max({g('ftp0')}+{lab('alco_ftp_pp')},{g('r_mkt')})+{on}*{g('Kh_nsfr')}*I(bk_nsfr_short)"),   # the ALCO's FTP, pushed up only below the NSFR floor
           # margin: PI on NII (integrator frozen while Tier 1 is below its floor: anti-windup) + the Tier 1 override
           S("s", f"{g('s0')}+{lab('alco_s_pp')}+{on}*({g('Kp_nii')}*I(bk_nii_err)+{g('Ki_nii')}*idt(I(bk_nii_err)*(1-min(I(bk_t1_short)*1e4,1)))/{YR}+{g('Kh_t1')}*I(bk_t1_short))")]),
        # Treasury: the funding cost (FTP) per maturity = the desk's FTP + the move of the risk-free curve at that maturity,
        # read at the interbank port. With the desk off the move passes one to one.
        S("ftp30", f"I(bk_ftp)+I(bk_rfr30)-{v['r_mkt'] + v['tp30']!r}"),
        S("ftp10", f"I(bk_ftp)+I(bk_rfr10)-{v['r_mkt'] + v['tp10']!r}"),
        S("ftp_on", f"I(bk_ftp)+I(bk_rmk)-{g('r_mkt')}"),
        S("rm", f"I(bk_ftp30)+I(bk_s)/2+{lab('step_rm_pp')}"),                                     # u1 mortgage rate (Menkveld eq. 3-4, 3-8): the 30-year FTP
        S("rf", f"I(bk_ftp10)+I(bk_s)/2+{e['rf0'] - e['rm0']!r}+{lab('step_rf_pp')}"),            # u3 firm-loan rate: the 10-year FTP
        # u2 savings rate: overnight; savers get only dep_beta of a move of the short rate
        # floored at 0 (9 Dec 2026): banks do not pass negative rates on to retail savers (Heider, Saidi & Schepens 2019,
        # 'Life below zero', Review of Financial Studies 32(10): euro-area retail deposit rates stuck at zero under negative policy rates)
        S("rs", f"max(I(bk_ftp)-I(bk_s)/2+{g('dep_beta')}*(I(bk_rmk)-{g('r_mkt')})+{lab('step_rs_pp')},0)"),
        S("dcs", lab("comp_rs_pp")),                                          # the competitor's savings-rate step
        S("theta", f"{g('theta0')}*(1-{g('uw_mobility')}*I(bk_uw))"),
        # borrowing room (30 Nov 2026): at the rate new borrowers pay, both banks weighted by their share of new lending
        # (without the competitor s_c = 0: My Bank's rate, as before); at the start that is the market's average rate
        # the competitor's effective share of new loans and resets: the loyal keep the start shares, the rest choose by the gap
        S("sce", f"{g('competitor')}*({g('comp_loyal')}*{e['c0']!r}+(1-{g('comp_loyal')})*I(bk_sc))"),
        S("rnew", "(1-I(bk_sce))*I(bk_rm)+I(bk_sce)*I(bk_rmc)"),
        # the income test moves with the households' income (9 Dec 2026: before, income was held at its start, so with income
        # growth the borrowing room shrank as prices rose and the mortgage book stayed flat)
        S("inc0", "idt(I(Income)*I(bk_w0))/max(idt(I(bk_w0)),1e-9)"),
        S("incx", f"1+u(time-{T0 + 0.5!r})*(I(Income)/max(I(bk_inc0),1e-9)-1)"),
        S("lti", f"{g('lti0')}*{_annuity('I(bk_rnew)*(1-I(bk_hra))')}/{_annuity(repr(e['rmavg0']))}*I(bk_incx)/I(bk_P)"),   # net of the deduction change
        S("lnew", f"-{g('soft')}*ln(exp(-{g('ltv_cap')}/{g('soft')})+exp(-I(bk_lti)/{g('soft')}))"),
        *_ladder(b, e, g, S),
        *_ladder(b, e, g, S, "c"),
        # the households' savings port (7 Dec 2026, Jesse: 'when the subsidy changes, the savings must move'): what households
        # save beyond their start flow I(L8) builds up in the deposits (both banks, by their start deposits)
        S("w0", f"u(time-{T0!r})-u(time-{T0 + 0.5!r})"),
        S("sav0", "idt(I(L8)*I(bk_w0))/max(idt(I(bk_w0)),1e-9)"),
        # households spend part of their extra savings (tau_sav years; 10, Claude's choice): the pile levels off instead of
        # growing forever (without it, deposits went 110 -> 274 with the CBS income path and lending drifted)
        # securities (sec_* in BANK_DEFAULTS): the expected return follows the 10-year rate, the savings rate is the
        # deposit-weighted rate of both banks; the gap (pp, 0 at the start) drives the branch R§Securities .. C§Securities_held
        S("rsavg", "(I(bk_rs)*I(bk_Dep)+I(bk_rsc)*I(bk_Depc))/(I(bk_Dep)+I(bk_Depc))"),
        S("sec_gap", f"{g('sec_on')}*u(time-{T0!r})*(100*({g('sec_rate_beta')}*(I(bk_rfr10)-{v['r_mkt'] + v['tp10']!r})-(I(bk_rsavg)-{g('rs0')}))"
                     f"-{g('sec_crash')}*((V(N046)-V(N042))/{80 * e['s_u']!r}+{v['shock_gain'] * (v['funding_cut'] > 0)!r}*I(bk_shape)))"),   # Covid pulse peak 80 V; crisis only when it is on
        S("vh0", "idt(V(N013)*I(bk_w0))/max(idt(I(bk_w0)),1e-9)"),          # the households' effort at rest (years 0-0.5)
        # the Government's account (see tax_inc0): tax above its start level minus the subsidies it pays, integrated
        S("tax0", "idt(I(Income_tax)*I(bk_w0))/max(idt(I(bk_w0)),1e-9)"),
        S("gov_sub", "I(Gov_step)+" + ("I(PID)" if b.get("gov_loop", 0) > 0 else "I(Owner_occupied_subsidies)")),
        S("vat0s", "idt(I(VAT)*I(bk_w0))/max(idt(I(bk_w0)),1e-9)"),
        S("gov_acc", f"idt((I(Income_tax)-I(bk_tax0)+I(VAT)-I(bk_vat0s))*u(time-{T0 + 0.5!r})-I(bk_gov_sub))/{YR}"),          # the households' effort at rest (years 0-0.5)
        S("Hsec", f"(V(NSEC2)-V(NSEC3))*{sec_C(v)!r}/{YR}"),
        # securities-market shock (see sec_shock_pct): the fall as a fraction, in a quarter, then back with sec_shock_rec years
        S("secx", f"{v['sec_shock_pct'] / 100!r}*min(max((time-{T0 + YR * v['sec_shock_year']!r})/{0.25 * YR!r},0),1)*exp(-max(time-{T0 + YR * (v['sec_shock_year'] + 0.25)!r},0)/{YR * max(v['sec_shock_rec'], 0.05)!r})"),
        S("Hval", f"({g('sec_H0')}+I(bk_Hsec)+I(bk_Hout)/{e['kD']!r})*(1-I(bk_secx))"),   # the households' securities at market value
        S("reval", f"-{g('sec_bank_hit')}*{g('sec_bank0')}*I(bk_secx)"),                  # My Bank's revaluation (OCI)
        # everything households put into the securities market (netlist units): the port branch + the savings out of the deposits
        S("secbuy", f"I(Securities)+(I(bk_sav_out)+{g('competitor')}*I(bk_sav_outc))/{e['kD']!r}"),
        # the securities price index (100 at the start): buying pressure (the holdings) up, the shocks down
        S("Psec", f"100-100*I(bk_secx)+{g('sec_on')}*({v['sec_impact'] / e['s_u']!r}*I(bk_Hsec)-{g('sec_drop')}*((V(N046)-V(N042))/{80 * e['s_u']!r}+{v['shock_gain'] * (v['funding_cut'] > 0)!r}*I(bk_shape)))"),                     # extra securities held (the capacitor's charge, in years of flow)
        # the deposits get the extra savings through the savings port (L8); the securities market has its own port on the
        # households' node (9 Dec 2026), so what households hold there never passed through the deposits
        # x kD (9 Dec 2026): the netlist's money in bank units, the same factor as the mortgage port
        # 9 Dec 2026 (Jesse: 'the money should come from somewhere'): the WHOLE savings port current goes into the deposits
        # (each bank by its start deposits, in bank units: x kD), and what leaves the deposits goes on to the Financial market
        # (households buy securities with it: the Securities bought pair) in proportion to the deposits, sized so that the start is at rest
        # (out = in at the start deposits). F: the deposits by this flow accounting; the rate gap moves the deposits around
        # it within a year (eta_dep, tau_dep). Replaces 'only the extra savings, spent over 10 years' (7 Dec 2026).
        S("sav_in", f"{v['Dep0'] / (v['Dep0'] + v['competitor'] * v['Depc0'])!r}*{e['kD']!r}*I(L8)"),
        S("sav_out", f"{v['Dep0'] / (v['Dep0'] + v['competitor'] * v['Depc0'])!r}*{e['kD']!r}*I(bk_sav0)*I(bk_F)/{g('Dep0')}*max(1+{g('out_per_pp')}*I(bk_sec_gap),0)"),
        S("F", f"{g('Dep0')}+idt((I(bk_sav_in)-I(bk_sav_out))*u(time-{T0 + 0.5!r})-(I(bk_psav)-{g('pre_free')})*I(bk_D)*I(bk_Dep)/(I(bk_Dep)+I(bk_Depc)))/{YR}"),
        f"B§Deposit_flow 0 0 I=(I(bk_F)*(1+{g('eta_dep')}*(I(bk_rs)-{g('rs0')}-(I(bk_rmk)-{g('r_mkt')})-I(bk_dcs))*100)-I(bk_Dep))/{g('tau_dep')}",  # drawn: Inflow
        S("Dep", f"{g('Dep0')}+idt(I(Deposit_flow))/{YR}"),                 # drawn: Deposits (capacitor)
        # securities bought out of the deposits above their start (both banks' customers, bank units): beyond the start flow
        # kD x sav0; they earn the same return as the other holdings (B§Securities_return)
        S("Hout", f"idt((I(bk_sav_out)+{g('competitor')}*I(bk_sav_outc)-{e['kD']!r}*I(bk_sav0))*u(time-{T0 + 0.5!r}))/{YR}"),
        # lending supply (26 Nov 2026): the bank lends credit_supply % less per 1% of funding lost (Khwaja & Mian 2008)
        # capped at 1 (7 Dec 2026): losing funding tightens credit (Khwaja & Mian); extra deposits do not loosen it (without
        # the cap a subsidy step ran away: more saving -> more deposits -> more lending -> higher prices -> ...)
        # funding LOST (7 Dec 2026): other banks' withdrawal + deposits below their start; growing deposits do not hide a crisis
        S("lsf", f"min(max(1-{fb}*{v['credit_supply'] * v['shock_gain']!r}*(({g('W0')}-I(bk_W))+max({g('Dep0')}-I(bk_Dep),0))/{v['Dep0'] + v['W0']!r},0.2),1)"),
        S("cash", "I(bk_Dep)+I(bk_E)+I(bk_W)-I(bk_M)-I(bk_Lf)"),
        # ---- competitor bank (B3; competitor=0: all of it zero)
        # its own rate, fixed: 0.3 pp below the bank's start rate (it has no ALM desk). Tied to the bank's rate, it followed the
        # bank's desk into a price war and failed without any crisis (Jesse, 26 Nov 2026: it should not)
        S("t1c_err", f"{g('competitor')}*({e['t1c_ref']!r}+{lab('ceo_c_t1_pp')}-I(bk_t1c))"),
        # its own ALM desk, the same two loops as My Bank's (Jesse, 2 Dec 2026: 'build an ALM desk in the competitor too'):
        # FTP loop on its NSFR (its own gains Kp_ftp_c, Ki_ftp_c) and a spread loop on its Tier 1 (its own gains Kp_c, Ki_c, on the rate).
        # No floor any more: before, its rate sat on its funding cost + premium + 0.2 pp and jumped 1.3 pp at the crisis
        # start, so it lost half its book while My Bank's desk moved gradually. Now the crisis reaches both rates the same
        # way: through the premium in their interest margins (Tier 1) and through their funding (NSFR).
        S("nsfrc_err", f"{g('competitor')}*({e['nsfrc_ref']!r}-I(bk_nsfrc))"),
        S("ftpc", f"{g('ftp0')}+" + (f"{g('comp_desk')}*u(time-{T0!r})*{g('Kh_nsfr')}*I(bk_nsfrc_short)+" if v['comp_desk_nii'] else "") + f"{1 - v['comp_desk_nii']!r}*{g('comp_desk')}*u(time-{T0!r})*({g('Kp_ftp_c')}*I(bk_nsfrc_err)+{g('Ki_ftp_c')}*idt(I(bk_nsfrc_err)*u(time-{T0!r}))/{YR})"),
        S("ic", f"idt(I(bk_t1c_err)*u(time-{T0!r}))/{YR}"),
        # its NII desk (comp_desk_nii): margin s_c = PI on (NII target - NII)/NII0; 0 when it runs the Tier 1 / NSFR desk
        S("niic_err", f"{g('competitor')}*({e['niic0']!r}-I(bk_niic))/{max(e['niic0'], 1e-6)!r}"),
        # its hard constraints (as My Bank's NII desk: same floors and gains): Tier 1 override on its margin, NSFR on its FTP
        S("t1c_short", f"{g('competitor')}*max({b['t1_floor_pct'] / 100!r}-I(bk_t1c),0)"),
        S("nsfrc_short", f"{g('competitor')}*max({b['nsfr_floor_pct'] / 100!r}-I(bk_nsfrc),0)"),
        S("sc_nii", f"{v['comp_desk_nii']!r}*{g('comp_desk')}*u(time-{T0!r})*({g('Kp_nii_c')}*I(bk_niic_err)+{g('Ki_nii_c')}*idt(I(bk_niic_err)*(1-min(I(bk_t1c_short)*1e4,1))*u(time-{T0!r}))/{YR}+{g('Kh_t1')}*I(bk_t1c_short))"),
        S("rmc", f"{e['rm0']!r}-{v['comp_gap_pp'] / 100!r}*u(time-{T0!r})+I(bk_rfr30)-{v['r_mkt'] + v['tp30']!r}+I(bk_ftpc)-{g('ftp0')}"
                 f"+{lab('comp_rm_pp')}+{1 - v['comp_desk_nii']!r}*{g('comp_desk')}*u(time-{T0!r})*({g('Kp_c')}*I(bk_t1c_err)+{g('Ki_c')}*I(bk_ic))" + ("+I(bk_sc_nii)/2" if v['comp_desk_nii'] else "")),  # sharper from year 0
        # u3c, its firm-loan rate at the 10-year point: u1c - 0.49 pp + (10-yr move - 30-yr move) + its step (My Bank's rule)
        S("rfc", f"I(bk_rmc)+{e['rf0'] - e['rm0']!r}+I(bk_rfr10)-{v['r_mkt'] + v['tp10']!r}-(I(bk_rfr30)-{v['r_mkt'] + v['tp30']!r})-{lab('comp_rm_pp')}+{lab('comp_rf_pp')}"),  # its mortgage-rate choice stays on mortgages (3 Dec 2026), as at My Bank
        S("sc", f"{g('competitor')}/(1+exp(-({e['a0']!r}+{e['beta']!r}*100*(I(bk_rm)-I(bk_rmc)))))"),   # its share of new lending
        S("lsfc", f"max(1-{fb}*{v['credit_supply'] * v['shock_gain']!r}*{v['Wc0'] / (v['Depc0'] + v['Wc0'])!r}*{g('funding_cut')}*I(bk_shape),0.2)"),
        # + switching at rate reset (2 Dec 2026: from the ladders): each bank's oldest vintage resets (a x B_N a year) and its
        #   customers choose a bank by s_c; within the fixed period they stay (the penalty takes away the gain of leaving)
        "B§Comp_flow 0 0 I=" + f"I(bk_sce)*I(bk_theta)*I(bk_V)*I(bk_lnew)*I(bk_lsfc)-I(bk_theta)*I(bk_Mc)-I(bk_Mc)/{b['T_amort']!r}+I(bk_sce)*{N_VINT / b['T_fix']!r}*I(bk_B{N_VINT})-(1-I(bk_sce))*{N_VINT / b['T_fix']!r}*I(bk_Bc{N_VINT})",
        S("Mc", f"{g('competitor')}*{g('Mc0')}+idt(I(Comp_flow))/{YR}"),
        S("Wc", f"{g('competitor')}*max({e['Wc0e']!r}+I(bk_Mc)-{g('Mc0')}+I(bk_Lfc)-{e['Lfc0']!r},0)*(1-{g('funding_cut')}*I(bk_shape))"),  # growth funded by other banks
        "B§Comp_firm_flow 0 0 I=" + f"I(bk_fl_c)-I(bk_Lfc)/{g('T_firm')}",          # its firm book: new loans - repayment
        S("Lfc", f"{e['Lfc0']!r}+idt(I(Comp_firm_flow))/{YR}"),
        # the competitor's savings: start + what my savers move to it after its savings-rate step (one-year lag)
        S("sav_inc", f"{v['Depc0'] / (v['Dep0'] + v['competitor'] * v['Depc0'])!r}*{e['kD']!r}*I(L8)"),
        S("sav_outc", f"{v['Depc0'] / (v['Dep0'] + v['competitor'] * v['Depc0'])!r}*{e['kD']!r}*I(bk_sav0)*I(bk_Fc)/{g('Depc0')}*max(1+{g('out_per_pp')}*I(bk_sec_gap),0)"),
        S("Fc", f"{g('competitor')}*{g('Depc0')}+idt((I(bk_sav_inc)-I(bk_sav_outc))*u(time-{T0 + 0.5!r})-{g('competitor')}*(I(bk_psav)-{g('pre_free')})*I(bk_D)*I(bk_Depc)/(I(bk_Dep)+I(bk_Depc)))/{YR}"),
        f"B§Comp_dep_flow 0 0 I={g('competitor')}*(I(bk_Fc)+{g('Dep0')}*{g('eta_dep')}*I(bk_dcs)*100-I(bk_Depc))/{g('tau_dep')}",
        S("Depc", f"{g('competitor')}*{g('Depc0')}+idt(I(Comp_dep_flow))/{YR}"),
        S("rsc", "I(bk_rs)+I(bk_dcs)" + ("-I(bk_sc_nii)/2" if v['comp_desk_nii'] else "")),   # only with its NII desk: a 0 x term still couples ngspice's equations (crisis runs broke)                       # its savings rate: mine + its step (- its NII margin / 2)                                      # its savings rate: mine + its step
        S("cashc", "I(bk_Depc)+I(bk_Ec)+I(bk_Wc)-I(bk_Mc)-I(bk_Lfc)"),
        S("niic", f"I(bk_rmbc)*I(bk_Mc)+I(bk_rfc)*I(bk_Lfc)+I(bk_rmk)*({g('cash_yield')}*max(I(bk_cashc),0)+min(I(bk_cashc),0))-{v['gap_penalty_pp'] / 100!r}*max(-I(bk_cashc),0)-I(bk_rsc)*I(bk_Depc)-(I(bk_rmk)+I(bk_prem))*I(bk_Wc)"),
        f"B§Comp_profit 0 0 I={g('competitor')}*({1 - v['tax_rate']!r}*({1 - v['cost_income']!r}*(I(bk_niic)+{g('other_income')})-{g('loss_uw')}*I(bk_uw)*I(bk_Mc)-{g('lf_loss')}*I(bk_Lfc)-{crisis_loss(b)!r}*I(bk_shape)*(I(bk_Mc)+I(bk_Lfc)))" + (f")*{1 - v['payout']!r}" if v['payout'] >= 0 else f"-{g('payc')}*I(bk_Ec)/{g('E0')})"),
        S("Ec", f"{g('competitor')}*({e['Ec0e']!r}+I(bk_reval))+idt(I(Comp_profit))/{YR}"),   # same balance sheet: the same revaluation
        S("t1c", f"{g('cet1_share')}*I(bk_Ec)/max(I(bk_rw_m)*I(bk_Mc)+{g('rw_firm')}*I(bk_Lfc),1e-6)"),
        S("nsfrc", f"({g('asf_dep')}*I(bk_Depc)+I(bk_Ec)+{g('asf_w')}*I(bk_Wc))/max({g('rsf_m')}*I(bk_Mc)+{g('rsf_f')}*I(bk_Lfc)+{g('competitor')}*{g('rsf_x')},1e-6)"),
        S("ltdc", "(I(bk_Mc)+I(bk_Lfc))/max(I(bk_Depc),1e-6)"),
        S("sharec", "I(bk_Mc)/I(bk_D)"),
        S("lsfm", "(1-I(bk_sce))*I(bk_lsf)+I(bk_sce)*I(bk_lsfc)"),           # the market's credit supply (new-lending weighted)
        S("rmavg", "(I(bk_M)*I(bk_rmb)+I(bk_Mc)*I(bk_rmbc))/I(bk_D)"),     # what households pay on average (each bank: its book's coupon)
        # Wholesale funding and any funding gap (negative cash: emergency borrowing) cost the market rate plus the
        # premium, which rises in the crisis. Without the gap term, losing funding made the bank richer (20 Nov 2026).
        S("prem", f"{g('w_prem')}+{v['premium_pp'] / 100!r}*I(bk_shape)"),
        # My Bank's interbank port (Jesse, 27 Nov 2026), a port pair like the other buses: loans = net borrowing from the
        # financial sector (other banks' deposits + central-bank borrowing - reserves), interest = net interest paid on it
        S("ib_pos", "I(bk_W)-I(bk_cash)"),
        S("ib_int", f"(I(bk_rmk)+I(bk_prem))*I(bk_W)-I(bk_rmk)*({g('cash_yield')}*max(I(bk_cash),0)+min(I(bk_cash),0))+{v['gap_penalty_pp'] / 100!r}*max(-I(bk_cash),0)"),
        S("nii", f"I(bk_rmb)*I(bk_M)+I(bk_rf)*I(bk_Lf)-I(bk_rs)*I(bk_Dep)-I(bk_ib_int)"),
        # retained profit (9 Dec 2026): (1 - tax) x ((1 - cost/income) x (NII + other income) - impairments) - dividend
        f"B§Net_interest 0 0 I={1 - v['tax_rate']!r}*({1 - v['cost_income']!r}*(I(bk_nii)+{g('other_income')})-{g('loss_uw')}*I(bk_uw)*I(bk_M)-{g('lf_loss')}*I(bk_Lf)-{crisis_loss(b)!r}*I(bk_shape)*(I(bk_M)+I(bk_Lf)))" + (f"*{1 - v['payout']!r}" if v['payout'] >= 0 else f"-{g('pay0')}*I(bk_E)/{g('E0')}"),  # drawn: NII
        S("E", f"{g('E0')}+idt(I(Net_interest))/{YR}+I(bk_reval)"),   # + the securities revaluation (OCI, 11 Dec 2026)                     # drawn: Equity (capacitor)
        S("rate", f"0.01033+{g('k_rate')}*({fb}*(I(bk_rmavg)-{e['rmavg0']!r})-I(bk_hra_p)*I(bk_rmavg))/{YR}"),   # what the housing market pays (avg over the banks)
    ]
    return rows, e


def _scen(b: dict) -> dict:
    """The housing scenario under the bank: Covid and the historical owner-occupied subsidy (x hist_subsidy) as in the main model."""
    # income_hist: 1 = the CBS historical income path; 2 = stable growth at its average, 1.53% a year (259.1 to 408.2 over
    # 30 years, scenario.py; Jesse, 2 Dec 2026: 'stable historical income growth'); 0 = stable, 0% growth (at rest)
    ih = b.get("income_hist", 1.0)
    inc = dict(income_path="stable", income_growth_pct=1.53) if ih >= 1.5 else dict(income_path="historical") if ih >= 0.5 else dict(income_path="stable", income_growth_pct=0)
    gov = dict(feedback=True, controller="custom", kp=b["gov_kp"], ki=max(b["gov_ki"], 0.01), kd=b["gov_kd"], derivative_filter=True,
               reference_base=P_START, target_growth_pct=0.0) if b.get("gov_loop", 0) > 0 else {}
    return {**BASE, **inc, "covid_scale": b["covid_scale"], "subsidy_scale": b["hist_subsidy"], "income_scale": 1 / (1 - b["tax_inc0"]), **gov}


def unit_scale(b: dict) -> float:
    """The one-unit factor s (see one_unit): the banks' mortgage book over the netlist's debt (100); 1 when off."""
    return (b["M0"] + (b["Mc0"] if b.get("competitor", 0) > 0 else 0.0)) / 100.0 if b.get("one_unit", 0) > 0 else 1.0


def _rescale(base: list[str], s: float) -> list[str]:
    """The housing netlist in one unit: every money source and every constant of a behavioural source x s (see one_unit).
    Linear elements need nothing; the power law of construction and the linearised B4 get their constants adjusted."""
    if s == 1.0:
        return base
    import re
    from . import netlist as nl
    from .scenario import B4_POINT
    num = lambda x: repr(float(x) * s)
    out = []
    for l in base:
        if l.startswith(("Incomeactual ", "I§Owner_occupied_subsidies ", "I§Rental_subsidies1 ")) and "PWL(" in l:
            l = nl._scale_pwl(l, s)
        elif l.startswith(("V§Maintenance_costs ", "V4 ")) and "PULSE(" in l:
            head, _, rest = l.partition("PULSE("); nums = rest.rstrip(")").split()
            nums[0], nums[1] = num(nums[0]), num(nums[1]); l = f"{head}PULSE({' '.join(nums)})"
        elif l.startswith("B§Construction "):
            l = l.replace("I=0.002*", f"I={0.002 * s ** 0.4!r}*")        # houses x s = 0.002 x s x (cost / s)^0.6
        elif l.startswith("B§Housing_services "):
            l = l.replace("I=48+", f"I={num(48)}+")
        elif l.startswith("B§Mortgage_Debt "):
            l = re.sub(r"\+100$", f"+{num(100)}", l.rstrip())
        elif l.startswith("B4 "):
            R0, Dr, I0, Do = (B4_POINT[k] * s for k in ("I(Rent)", "I(Demand_rent)", "I(Imputed_rent)", "I(Demand_owner_occupied)"))
            rent = f"({R0 / Dr:.8g}+(I(Rent)-{R0:.8g})/{Dr:.8g}-{R0:.8g}*(I(Demand_rent)-{Dr:.8g})/{Dr ** 2:.8g})"
            own = f"({I0 / Do:.8g}+(I(Imputed_rent)-{I0:.8g})/{Do:.8g}-{I0:.8g}*(I(Demand_owner_occupied)-{Do:.8g})/{Do ** 2:.8g})"
            l = f"B4 N027 0 V=-{nl.B4_GAIN * s:.8g}*({rent}-{own})"
        elif l.startswith("B§Reference "):
            l = re.sub(r"I=([0-9.]+)\*", lambda m: f"I={num(m[1])}*", l, count=1)
        elif l.startswith("B§PID "):
            l = l.replace(",-60,600)", f",{num(-60)},{num(600)})")
            l = re.sub(r"if\(time<=0,([-0-9.e]+),", lambda m: f"if(time<=0,{num(m[1])},", l)
        elif l.startswith(("B§PID_I_Robust ", "B§PID_I ", "B§PID_F ")):
            l = re.sub(r",([-0-9.e]+)\)$", lambda m: f",{num(m[1])})", l.rstrip())
        out.append(l)
    return out


def lines(b: dict, alm_on: bool = True, housing_feedback: bool = True) -> tuple[list[str], dict]:
    s_u = unit_scale(b)
    b = {**b, "_s": s_u}
    base = _rescale(build(Scenario(**_scen(b)), u_start=0.0), s_u)   # u_start: closed loop starts at rest (price on the reference, subsidy 0)
    rows, e = desk(b, alm_on, housing_feedback)
    fb = "1" if housing_feedback else "0"
    t_gov = T0 + YR * b["gov_year"]
    out = []
    for l in base:
        if l.startswith("V§Shock_covid ") and b["shock_gain"] * s_u != 1.0 and "PULSE(" in l:   # shock_gain (and the unit) on the Covid pulse
            head, _, rest = l.partition("PULSE("); nums = rest.rstrip(")").split()
            nums[1] = repr(float(nums[1]) * b["shock_gain"] * s_u); l = f"{head}PULSE({' '.join(nums)})"
        elif l.startswith("V§Shock_financialcrisis "):
            l = l.split("PWL(")[0] + "PWL(0 0 1 0)"  # crisis comes from other banks, not from the firms
        elif l.startswith("I§Mortgages "):
            # the whole market's new lending (both banks; without the competitor D = M and lsfm = lsf, as before)
            l = (f"B§Mortgages 0 N007 I=(I(bk_theta)*I(bk_V)*I(bk_lnew)*I(bk_lsfm)-I(bk_theta)*I(bk_D)-I(bk_D)/{b['T_amort']!r})/{YR * e['kD']!r}")
            # credit conditions reach housing demand (see k_credit); bank mode only, the thesis netlist is untouched
            out.append(f"B§Credit_conditions 0 N007 I={b['k_credit'] * s_u!r}*(I(bk_lsfm)-1)")
        elif l.startswith("Interest_Rates "):  # drawn: Mortgage rate (ALM), on the same nodes as the old fixed input
            n1, n2 = l.split()[1:3]
            l = f"B§Mortgage_rate_ALM {n1} {n2} I=I(bk_rate)"
        elif l.startswith("B§Mortgage_interest "):
            l = "B§Mortgage_interest N007 0 I=I(Mortgage_debt)*I(Mortgage_rate_ALM)"
        elif l.startswith("I8 "):  # firm-loan port: the netlist's credit path stays as the crisis clock only
            pwl = l.split(None, 3)[3]
            # a 1-ohm load (7 Dec 2026): LTspice drops a current source shorted 0-0 ("both pins shorted"), ngspice keeps it
            out += [f"I§Crisis_timing 0 NCT {pwl}", "R§Crisis_load NCT 0 1"]
            l = f"B§Firm_loans 0 N008 I=(I(bk_fl_me)+I(bk_fl_c))/{e['kFn']!r}"   # the market's new firm loans in the netlist's units (30 a year at rest)
        elif l.startswith("B5 "):  # firm-loan interest floats with the loan rate and the firm-loan stock
            l = (f"B5 N001 N003 I={10 * s_u!r}*(I(bk_Lf)*(1+{fb}*(I(bk_rf)/{e['rf0']!r}-1))+I(bk_Lfc)*(1+{fb}*(I(bk_rfc)/{e['rf0']!r}-1)))"
                 f"/{b['Lf0'] + e['Lfc0']!r}+0.001*idt(I(I1))")   # both banks' firm loans
        elif l.startswith("V4 "):
            # the securities market (see sec_* in BANK_DEFAULTS): its own port pairs on the households' node N013, next to the
            # savings port (9 Dec 2026, multiport): households choose between consumption, savings and securities by the
            # efforts at their node.
            #   securities bought: R§Securities_buy (the households' friction, as R18 on savings) -> port NSEC1 ->
            #     L§Securities (inertia) -> C§Securities_held (the holdings: its charge) -> B§Securities_incentive
            #     (the market's expected return as an effort: the households' rest effort - k x return gap)
            #   securities return: B§Securities_return (yield x holdings) -> port NSECR -> R§Securities_income -> N013
            # At rest no current: the incentive equals the households' effort, held at its start value from year 0.5
            # (sec_on = 0: it follows the effort, so the branch never carries a current).
            # When the households' effort rises (more income or subsidy), they buy; when the gap moves, they buy or sell.
            k = b["sec_per_pp"] * YR / sec_C(b) * s_u                        # volts per pp: held = C * k * gap / YR = sec_per_pp * gap (x s: one unit)
            out += [f"R§Securities_buy N013 NSEC1 {SEC_R!r}", "L§Securities NSEC1 NSEC2 1.9", f"C§Securities_held NSEC2 NSEC3 {sec_C(b)!r}",
                    f"B§Securities_incentive NSEC3 0 V=V(N013)+{b['sec_on']!r}*u(time-{T0 + 0.5!r})*(I(bk_vh0)-V(N013))-{k!r}*I(bk_sec_gap)+{k * b.get('sec_flight_pp', 0.0)!r}*I(bk_secx)",   # + the crash (sec_flight_pp)
                    # the return on all extra holdings: the port branch's and the savings moved out of the deposits (10 Dec 2026)
                    f"B§Securities_return 0 NSECR I={b['sec_yield']!r}*({b['sec_on']!r}*I(bk_Hsec)+I(bk_Hout)/{e['kD']!r})", "R§Securities_income NSECR N013 3"]   # the return to the households (R as R2 on savings interest)
        elif l.startswith("L§F_loans "):
            # the firms' capital (see prod_fn): loans + retained profits charge C§Capital, R§Depreciation drains it (RC = 1/delta years)
            Ccap = 100.0
            l = "L§F_loans N010 NCAP 1"
            out += [f"C§Capital NCAP 0 {Ccap!r}", f"R§Depreciation NCAP 0 {YR / b['prod_delta'] / Ccap!r}",
                    f"B§Retained_profits 0 NCAP I={b['ret0'] / 30.0 * b['firm_new0'] * e['kF'] / e['kFn']!r}*I(bk_frev)"]   # ret0 per 30 of the firms' loans at rest
        elif l.startswith("R12 ") and b.get("sec_shock_pct", 0) != 0:
            # the wealth effect of the securities shock (see mpc_fin): a series source in the consumption branch
            n = l.split(); r12 = float(n[3])
            l = f"R12 {n[1]} PWE {n[3]}"
            out.append(f"B§Wealth_effect PWE {n[2]} V={r12!r}*{b['mpc_fin']!r}*{b['sec_H0']!r}*I(bk_secx)")
        elif l.startswith("B11 "):
            l = "B11 0 N043 I=I(F_consumption)*0.02*I(bk_y)"   # goods supply x the production index
        elif l.startswith("B2 "):
            l = f"B2 0 N011 I={5 * s_u!r}*I(bk_rs)/{e['rs0']!r}+0.000*idt(I(V4))"   # savings interest follows the savings rate
        elif l.split()[:1] in (["R4"], ["R6"]):   # the subsidy divider (imp_split, see BANK_DEFAULTS)
            n = l.split(); tot = 1.933 + 1.289
            l = f"{n[0]} {n[1]} {n[2]} {tot * (1 - b['imp_split']) if n[0] == 'R4' else tot * b['imp_split']!r}"
        elif l.startswith("I§Owner_occupied_subsidies "):
            # historical subsidy path stays (x hist_subsidy); the user's step is a second source on the same node
            out.append(f"I§Gov_step 0 N031 PWL(0 0 {t_gov:.3f} 0 {t_gov + 3:.3f} {b['gov_step']!r})")
            # the government's income tax at the income port (see tax_inc0 in BANK_DEFAULTS)
            t_tax = T0 + YR * b["tax_year"]
            out.append(f"B§Income_tax N041 0 I=({b['tax_inc0']!r}+{b['tax_pp'] / 100!r}*min(max((time-{t_tax!r})/{0.25 * YR!r},0),1))*I(Incomeactual)")
            # VAT at the consumption port (see vat0)
            t_vat, vr = T0 + YR * b["vat_year"], f"({b['vat0']!r}+{b['vat_pp'] / 100!r}*min(max((time-{T0 + YR * b['vat_year']!r})/{0.25 * YR!r},0),1))"
            out.append(f"B§VAT N037 0 I={vr}/(1+{vr})*I(Consumption)")
        elif l.startswith(".tran"):
            out += rows
        out.append(l)
    for must in ("B§Mortgages ", "B§Mortgage_interest ", "B2 ", "I§Owner_occupied_subsidies ", "B§Firm_loans ", "B5 ", "B§Mortgage_rate_ALM "):
        assert any(l.startswith(must) and ("bk_" in l or "Crisis_timing" in l or "Mortgage_rate_ALM" in l or must.startswith("I§")) for l in out), must
    return out, e


SIGNALS = {  # output name: (trace, scale)
    "price_index": ("I(Bk_p)", 100), "underwater_pct": ("I(Bk_uw)", 100), "book_ltv_pct": ("I(Bk_ltv)", 100),
    "mortgage_book": ("I(Bk_m)", 1), "tier1_pct": ("I(Bk_t1)", 100), "ltf_pct": ("I(Bk_ltf)", 100), "nsfr_pct": ("I(Bk_nsfr)", 100), "asf": ("I(Bk_asf)", 1), "rsf": ("I(Bk_rsf)", 1),
    "firm_loans": ("I(Bk_lf)", 1), "firm_new_loans": ("I(Firm_loans)", 1),
    "mortgage_rate_pct": ("I(Bk_rm)", 100), "savings_rate_pct": ("I(Bk_rs)", 100), "ftp_pct": ("I(Bk_ftp)", 100),
    "spread_pct": ("I(Bk_s)", 100), "wholesale_funding": ("I(Bk_w)", 1), "deposits": ("I(Bk_dep)", 1),
    "equity": ("I(Bk_e)", 1), "new_lending": ("I(Mortgages)", YR), "firm_lending": ("I(L7)", 1),
    "savings_interest": ("I(L15)", 1), "subsidy": ("I(Gov_step)", 1), "hra_change_pp": ("I(Bk_hra)", 100), "subsidy_hist": ("I(Owner_occupied_subsidies)", 1), "crisis": ("I(Bk_shape)", 100), "covid": ("covid", 1),
    # competitor bank (B3; zero while it is off)
    "comp_share_pct": ("I(Bk_sharec)", 100), "comp_tier1_pct": ("I(Bk_t1c)", 100), "comp_nsfr_pct": ("I(Bk_nsfrc)", 100), "comp_ltd_pct": ("I(Bk_ltdc)", 100),
    "comp_book": ("I(Bk_mc)", 1), "comp_firm_loans": ("I(Bk_lfc)", 1), "comp_firm_rate_pct": ("I(Bk_rfc)", 100), "comp_firm_share_pct": ("I(Bk_sf)", 100), "comp_deposits": ("I(Bk_depc)", 1), "comp_savings_rate_pct": ("I(Bk_rsc)", 100),
    "securities_held": ("I(Bk_hsec)", 1), "securities_flow": ("I(Securities)", 1), "securities_gap_pp": ("I(Bk_sec_gap)", 1), "securities_price": ("I(Bk_psec)", 1), "securities_return": ("I(Securities_return)", 1),
    "production_index": ("I(Bk_y)", 100), "capital": ("V(ncap)", 1), "retained_profits": ("I(Retained_profits)", 1),
    "savings_in": ("I(Bk_sav_in)", 1), "savings_onward": ("I(Bk_sav_out)", 1), "securities_bought_total": ("I(Bk_secbuy)", 1), "securities_value": ("I(Bk_hval)", 1), "securities_shock_pct": ("I(Bk_secx)", 100), "consumption": ("I(Consumption)", 1),
    "income_tax": ("I(Income_tax)", 1), "vat": ("I(Vat)", 1), "gov_subsidy": ("I(Bk_gov_sub)", 1), "gov_account": ("I(Bk_gov_acc)", 1),
    "nii": ("I(Bk_nii)", 1), "interbank": ("I(Bk_ib_pos)", 1), "firm_rate_pct": ("I(Bk_rf)", 100), "comp_equity": ("I(Bk_ec)", 1), "comp_mortgage_rate_pct": ("I(Bk_rmc)", 100),
}


def _run(text_lines: list[str]) -> dict[str, np.ndarray]:
    """ngspice run that keeps the part before a breakdown (ngspice stops when the loop runs away)."""
    text, names, tstart = ngspice.translate(text_lines)
    # A safety net (30 Nov 2026): on Windows ngspice 45.2 one combination (competitor + crisis) never finished: it got
    # stuck in ever smaller time steps at a kink, while the same run takes 0.5 s on the Mac and every variant without one
    # of its parts 1 s on Windows. A run that has not finished in 15 s is tried again with the Gear method, then with a
    # stricter tolerance (a different path past the kink). A run that stops early because the model leaves its valid
    # range does return data and is kept as it is.
    attempts = [text, text.replace(".options method=trap", ".options method=gear"), text.replace(".options method=trap", ".options method=trap reltol=1e-4")]
    log: list[str] = []
    for k, t in enumerate(attempts):
        vec, log = ngspice._run_text(t, limit=15.0 if k < len(attempts) - 1 else None)
        if "time" in vec and vec["time"].size >= 2:
            break
    if "time" not in vec or vec["time"].size < 2:
        raise RuntimeError("ngspice returned no data: " + " | ".join(log))   # ngspice's own last lines (CI annotation)
    tr = {"time": vec["time"] - tstart}
    tr.update(ngspice._traces(vec, names, vec["time"].size))
    tr["covid"] = tr.get("V(n046)", 0 * tr["time"]) - tr.get("V(n042)", 0 * tr["time"])  # V§Shock_covid N046 N042 (in the netlist's unit; simulate divides by s)
    if "I(Mortgage_rate_alm)" in tr:  # the housing series read the old input under its own name
        tr["I(Interest_rates)"] = tr["I(Mortgage_rate_alm)"]
    return tr


def simulate(overrides: dict | None = None, alm_on: bool = True, housing_feedback: bool = True, n: int = 291, full: bool = False) -> dict:
    """JSON-ready result on n points over the 29 years of the run (None after a breakdown). full=True adds "result":
    the same run in the format of the housing runs (scenario.evaluate), for the model canvas (ModelMap)."""
    b = {**BANK_DEFAULTS, **(overrides or {})}
    if b["shock_scen"] > 0:  # an SOT rate shock runs alone: no Covid, no financial crisis (Jesse, 27 Nov 2026)
        b.update(covid_scale=0.0, funding_cut=0.0, premium_pp=0.0, income_hist=0.0)  # and a calm income path
    L, e = lines(b, alm_on, housing_feedback)
    tr = _run(L)
    tr["covid"] = tr["covid"] / e["s_u"]   # the Covid shock in its own size (80 at the peak), whatever the unit
    run_result = None
    if full:
        s = Scenario(**_scen(b))
        try:
            run_result = {**evaluate(s, {k: v for k, v in tr.items() if k != "covid"}), "scenario": s.model_dump(), "engine": "ngspice (PySpice), bank netlist",
                          "model_version": "bank-netlist-experimental", "netlist_sha256": "", "netlist": "\n".join(l for l in L if not (l.startswith("*") and "/" in l))}  # the netlist as run, for the breadboard tooltips (no file-path comments)
        except ValueError:  # a run that breaks down has non-finite values; the canvas then shows no values
            run_result = None
        if run_result:  # ratios and rates in percent on the canvas (Tier 1 16.3, not 0.163); r = the Tier 1 target
            for k in ("I(Bk_t1)", "I(Bk_ltf)", "I(Bk_rm)", "I(Bk_rs)", "I(Bk_ftp)", "I(Bk_s)", "I(Bk_uw)", "I(Bk_ltv)", "I(Bk_ltf_err)", "I(Bk_t1_err)", "I(Bk_rate)", "I(Bk_nsfr)", "I(Bk_nsfr_err)", "I(Bk_t1c)", "I(Bk_nsfrc)", "I(Bk_ltdc)", "I(Bk_sharec)", "I(Bk_rmc)", "I(Bk_rsc)", "I(Bk_rfc)", "I(Bk_ftpc)", "I(Bk_nsfrc_err)", "I(Bk_sf)", "I(Bk_rmk)", "I(Bk_rf)", "I(Bk_ftp30)", "I(Bk_ftp10)", "I(Bk_ftp_on)", "I(Bk_rfr10)", "I(Bk_rfr30)", "I(Bk_hra)"):
                if k in run_result["traces"]:
                    # from the raw solver output, not from the 4-decimal traces: a ratio of 0.2001 x 100 moved in steps
                    # of 0.01 pp, a staircase in small moves (competitor's market share, 27 Nov 2026)
                    raw_k = next((r for r in tr if r.lower() == k.lower()), None)
                    if raw_k is not None:
                        yr = np.asarray(run_result["year"], dtype=float) - YEAR_AT_RAW_ZERO
                        run_result["traces"][k] = [round(float(x) * 100, 4) for x in np.interp(yr, tr["time"] / YR, np.nan_to_num(tr[raw_k]))]
                    else:
                        run_result["traces"][k] = [round(x * 100, 4) for x in run_result["traces"][k]]
            after = (np.asarray(run_result["year"], dtype=float) - YEAR_AT_RAW_ZERO) >= b["step_year"]   # the CEO's decision year
            run_result["traces"]["Bank_target_t1"] = [round(100 * e["t1_ref"] + b["ceo_t1_pp"] * a, 4) for a in after]
            run_result["traces"]["Comp_target_t1"] = [round(100 * e["t1c_ref"] + b["ceo_c_t1_pp"] * a, 4) for a in after]
            yrs0 = np.asarray(run_result["year"], dtype=float) - YEAR_AT_RAW_ZERO
            for T, tp in ((0, 0.0), (2, b["tp2"]), (5, b["tp5"]), (10, b["tp10"]), (20, b["tp20"]), (30, b["tp30"])):  # B2: the yield curve (%), 0-30 years
                dR = rate_shock(b, max(T, 0.25)) * (yrs0 >= b["shock_year"]) + b["par_pp"] / 100 * (yrs0 >= (b["par_year"] or b["shock_year"]))     # + the rate shock from shock_year on
                run_result["traces"][f"Yield:{T}"] = [round(100 * (b["r_mkt"] + tp + d), 4) for d in dR]
            # The loop on the canvas (Menkveld Fig. 3-2): r = financial targets, y = financial reports, e = r - y for both
            # channels (target minus measured). The FTP controller uses the opposite sign (loan-to-deposit above target -> FTP up).
            tt = run_result["traces"]
            tt["Bank_target_ltd"] = [round(100 * e["ltf_ref"], 4)] * len(run_result["year"])
            tt["Bank_target_nsfr"] = [round(100 * e["nsfr_ref"] + b["ceo_nsfr_pp"] * a, 4) for a in after]
            tt["Comp_target_nsfr"] = [round(100 * e["nsfrc_ref"], 4)] * len(run_result["year"])   # its FTP loop's reference (4 Dec 2026: target line in the plot)
            if b["desk_nii"]:  # NII desk (4 Dec 2026): the NII target (raised while Tier 1 is below its floor); Tier 1 and NSFR plots show the floors
                tt["Bank_target_nii"] = [round(float(x), 4) for x in np.interp(yrs0, tr["time"] / YR, np.nan_to_num(tr["I(Bk_nii_ref)"]))]
                tt["Bank_target_t1"] = [b["t1_floor_pct"]] * len(run_result["year"])      # the hard floors (11 Dec 2026)
                tt["Bank_target_nsfr"] = [b["nsfr_floor_pct"]] * len(run_result["year"])
            if b.get("comp_desk_nii", 0) and b.get("competitor", 0):   # the competitor's NII target (its start NII)
                tt["Comp_target_nii"] = [round(e["niic0"], 4)] * len(run_result["year"])   # no Tier 1 / NSFR targets in the NII desk (11 Dec 2026)
            if "I(Bk_nsfr_err)" in tt:
                tt["Bank_dev_nsfr"] = list(tt["I(Bk_nsfr_err)"])
            # ALM Reporting (25 Nov 2026): the statements on the canvas's own time grid, read by the Play cursor
            yrs = np.asarray(run_result["year"], dtype=float) - YEAR_AT_RAW_ZERO
            led = bank_ledger(tr, b, e, yrs, tr["time"] / YR, np.ones(yrs.size, dtype=bool))
            for k, vals in led["values"].items():
                tt["Ledger:" + k] = vals
            run_result["ledger"] = {k: led[k] for k in ("version", "groups", "accounts", "links", "basis", "thresholds")}
            # the mortgage portfolio box in Treasury (Jesse, 2 Dec 2026): each vintage's balance and coupon (%) at the cursor
            for i in range(1, N_VINT + 1):
                tt[f"Port:b{i}"] = [round(float(x), 3) for x in np.interp(yrs, tr["time"] / YR, np.nan_to_num(tr[f"I(Bk_b{i})"]))]
                tt[f"Port:cp{i}"] = [round(float(x) * 100, 4) for x in np.interp(yrs, tr["time"] / YR, np.nan_to_num(tr[f"I(Bk_cp{i})"]))]
                if f"I(Bk_bc{i})" in tr:  # the competitor's ladder (2 Dec 2026)
                    tt[f"Port:bc{i}"] = [round(float(x), 3) for x in np.interp(yrs, tr["time"] / YR, np.nan_to_num(tr[f"I(Bk_bc{i})"]))]
                    tt[f"Port:cpc{i}"] = [round(float(x) * 100, 4) for x in np.interp(yrs, tr["time"] / YR, np.nan_to_num(tr[f"I(Bk_cpc{i})"]))]
            run_result["portfolio_tau"] = ((N_VINT - np.arange(N_VINT) - 0.5) * b["T_fix"] / N_VINT).tolist()
            # the Tax administration's statements (9 Dec 2026)
            from .bank_ledger import ledger_gov
            lg = ledger_gov(tr, b, yrs, tr["time"] / YR, np.ones(yrs.size, dtype=bool))
            for k, vals in lg["values"].items():
                tt["LedgerG:" + k] = vals
            run_result["ledger_gov"] = {k: lg[k] for k in ("version", "groups", "accounts", "links", "basis", "thresholds")}
            if b["competitor"] > 0:  # the competitor's statements (its tile opens into them)
                from .bank_ledger import ledger_comp
                lc = ledger_comp(tr, b, e, yrs, tr["time"] / YR, np.ones(yrs.size, dtype=bool))
                for k, vals in lc["values"].items():
                    tt["LedgerC:" + k] = vals
                run_result["ledger_comp"] = {k: lc[k] for k in ("version", "groups", "accounts", "links", "basis", "thresholds")}
            if "I(Bk_t1_err)" in tt and "I(Bk_ltf_err)" in tt:
                tt["Bank_dev_t1"] = list(tt["I(Bk_t1_err)"])
                tt["Bank_dev_ltd"] = [None if x is None else round(-x, 4) for x in tt["I(Bk_ltf_err)"]]
    t = tr["time"] / YR
    T_END = 29.0
    grid = np.linspace(0, T_END, n)
    reached = float(t[-1])
    P = tr["I(Bk_p)"]
    bad = ~np.isfinite(P) | (P <= 0.02)
    for k, (trace, _) in SIGNALS.items():
        bad |= ~np.isfinite(tr[trace])
    stop = float(t[np.argmax(bad)]) if bad.any() else (T_END if reached >= T_END - 0.05 else reached)
    out: dict = {"t_years": [round(float(x), 3) for x in grid]}
    for k, (trace, sc) in SIGNALS.items():
        y = np.interp(grid, t, np.nan_to_num(tr[trace]) * sc)
        out[k] = [round(float(val), 4) if x <= stop + 1e-9 else None for x, val in zip(grid, y)]
    ok = stop >= T_END - 0.05
    valid = grid <= stop + 1e-9
    def arr(k): return np.array([x for x, keep in zip(out[k], valid) if keep], dtype=float)
    cr = np.array([c or 0 for c in out["crisis"]])
    on = grid[cr > 1]
    out["ledger"] = bank_ledger(tr, b, e, grid, t, valid)  # ALM Reporting: the bank's statements and key figures
    out["portfolio"] = _portfolio(tr, b, grid, t, valid)
    # no calendar (9 Dec 2026, Jesse: 'move away from the historical case: 1996 till now has little to match to'): the ALM
    # model runs on years 0-29; the crisis and Covid stay as scenario shocks at their place in the run
    if run_result:
        run_result["year"] = [round(float(y) - YEAR_AT_RAW_ZERO, 4) for y in run_result["year"]]
    out.update(
        result=run_result, year0=0.0,
        ok=bool(ok), breakdown_year=None if ok else round(stop, 2),
        crisis_years=[round(float(on.min()), 2), round(float(on.max()), 2)] if on.size else None,
        targets=dict(tier1_pct=round(100 * e["t1_ref"], 2), ltf_pct=round(100 * e["ltf_ref"], 2), nsfr_pct=round(100 * e["nsfr_ref"], 2)),
        start=dict(underwater_pct=round(100 * e["uw0"], 2), book_ltv_pct=round(float(100 * e["ltv0"]), 2),
                   mortgage_rate_pct=round(100 * e["rm0"], 2), savings_rate_pct=round(100 * e["rs0"], 2)),
        summary=None if valid.sum() < 2 else dict(
            min_price_pct=round(float(arr("price_index").min() - 100), 2),
            max_price_after_crisis_pct=round(float(arr("price_index")[grid[valid] > (on.max() if on.size else 0)].max(initial=-1e9) - 100), 2),
            max_underwater_pct=round(float(arr("underwater_pct").max()), 2),
            min_tier1_pct=round(float(arr("tier1_pct").min()), 2), min_nsfr_pct=round(float(arr("nsfr_pct").min()), 2),
            mortgage_rate_range_pct=[round(float(arr("mortgage_rate_pct").min()), 2), round(float(arr("mortgage_rate_pct").max()), 2)]),
    )
    return out


def _portfolio(tr: dict, b: dict, grid: np.ndarray, t: np.ndarray, valid: np.ndarray) -> dict:
    """The mortgage portfolio on the output grid for the Portfolio lab: the vintages (balance, coupon %) and the economic
    value as a function of a parallel rate move dr (pp), with prepayment reacting (ev) and held at today's level (ev_fixed).
    EV(s) is the Laplace transform of the vintages' cash flows at s = new-loan rate + dr (see bank_ledger.ev_vintages)."""
    from .bank_ledger import ev_vintages
    T = lambda k: np.interp(grid, t, np.nan_to_num(tr[k]))
    B = np.stack([T(f"I(Bk_b{i})") for i in range(1, N_VINT + 1)], axis=-1)
    c = np.stack([T(f"I(Bk_cp{i})") for i in range(1, N_VINT + 1)], axis=-1)
    r, th = T("I(Bk_rnew)")[:, None], T("I(Bk_theta)")[:, None]
    shifts = np.round(np.arange(-3.0, 3.0001, 0.25), 2)
    curve = lambda opt: np.stack([ev_vintages(B, c, r, th, b, d / 100, opt) for d in shifts], axis=-1)
    idx = np.arange(0, grid.size, 3)                     # every third point (0.3 years): the lab reads the nearest one
    keep = lambda a, d: [[round(float(x), d) for x in a[i]] if valid[i] else None for i in idx]
    return dict(t_years=[round(float(grid[i]), 3) for i in idx], shifts=shifts.tolist(), ev=keep(curve(True), 2), ev_fixed=keep(curve(False), 2),
                balance=keep(B, 2), coupon_pct=keep(100 * c, 3),
                tau=((N_VINT - np.arange(N_VINT) - 0.5) * b["T_fix"] / N_VINT).tolist(), fixed_book=b["fixed_book"] > 0,
                params=dict(pre_free=b["pre_free"], pre_port=b["pre_port"], pre_beta=b["pre_beta"], pre_theta=b["pre_theta"], T_fix=b["T_fix"]))


# What the site may change, with its slider range (anything else is rejected, values are clamped).
RANGES = {"funding_cut": (0.0, 1.0), "premium_pp": (0.0, 4.0), "k_rate": (1.0, 900.0),
          "Kp_ftp": (0.0, 1.0), "Ki_ftp": (0.0, 1.0), "Kp_s": (0.0, 3.0), "Ki_s": (0.0, 3.0),
          "uw_mobility": (0.0, 0.5), "theta0": (0.03, 0.10), "sigma_ltv": (0.25, 0.6),
          "gov_step": (-60.0, 60.0), "shock_gain": (1.0, 5.0), "sec_on": (0.0, 1.0), "sec_rate_beta": (0.0, 1.0), "sec_impact": (0.0, 5.0), "sec_drop": (0.0, 60.0), "sec_per_pp": (0.0, 60.0), "tau_sec": (0.25, 10.0), "sec_yield": (0.0, 0.10), "sec_crash": (0.0, 10.0), "sec_shock_pct": (0.0, 80.0), "w_follow": (0.0, 1.0), "comp_desk_nii": (0.0, 1.0), "Kp_nii_c": (0.0, 0.5), "Ki_nii_c": (0.0, 0.5), "sec_shock_year": (1.0, 25.0), "sec_shock_rec": (0.25, 10.0), "sec_bank_hit": (0.0, 1.0), "sec_flight_pp": (0.0, 20.0), "payout": (-1.0, 1.0), "mpc_fin": (0.0, 0.1), "gov_year": (1.0, 25.0), "tax_pp": (-10.0, 10.0), "tax_year": (1.0, 25.0), "vat_pp": (-10.0, 10.0), "vat_year": (1.0, 25.0), "gov_loop": (0.0, 1.0), "prod_fn": (0.0, 3.0), "ret0": (0.0, 100.0), "prod_delta": (0.01, 0.15), "gov_kp": (0.0, 50.0), "gov_ki": (0.01, 20.0), "gov_kd": (0.0, 50.0), "hra_pp": (-52.0, 52.0), "hra_year": (1.0, 25.0), "hra_ramp": (0.0, 10.0), "covid_scale": (0.0, 2.0), "hist_subsidy": (0.0, 10.0),
          "credit_supply": (0.0, 1.5), "k_credit": (0.0, 400.0), "eta_firm": (0.0, 0.30),
          "step_rm_pp": (-2.0, 2.0), "step_rs_pp": (-2.0, 2.0), "step_rf_pp": (-2.0, 2.0), "comp_rm_pp": (-2.0, 2.0), "comp_rs_pp": (-2.0, 2.0), "step_year": (1.0, 25.0), "ceo_t1_pp": (-4.0, 4.0), "ceo_nsfr_pp": (-30.0, 30.0), "ceo_c_t1_pp": (-4.0, 4.0), "T_fix": (3.0, 30.0), "comp_rf_pp": (-2.0, 2.0), "comp_Lf0": (0.0, 40.0), "fixed_book": (0.0, 1.0), "pre_port": (0.0, 1.0), "pre_beta": (0.0, 5.0),
          "competitor": (0.0, 1.0), "shock_scen": (0.0, 6.0), "par_pp": (-3.0, 3.0), "par_year": (0.0, 25.0), "income_hist": (0.0, 2.0), "shock_year": (1.0, 25.0), "comp_desk": (0.0, 1.0), "Kp_c": (0.0, 3.0), "Ki_c": (0.0, 3.0), "Kp_ftp_c": (0.0, 1.0), "Ki_ftp_c": (0.0, 1.0), "comp_t1_target_pct": (0.0, 14.0), "comp_gap_pp": (0.0, 1.0), "comp_share_per_pp": (0.0, 3.0), "comp_loyal": (0.0, 1.0), "loss_crisis": (0.0, 0.02), "desk_nii": (0.0, 1.0), "Kp_nii": (0.0, 0.2), "Ki_nii": (0.0, 0.2), "alco_nii_pct": (-30.0, 30.0), "alco_ftp_pp": (-2.0, 2.0), "alco_s_pp": (-2.0, 2.0), "t1_floor_pct": (6.0, 20.0), "nsfr_floor_pct": (100.0, 150.0), "Kc_t1": (0.0, 50.0), "Kc_nsfr": (0.0, 2.0), "Kh_t1": (0.0, 50.0), "Kh_nsfr": (0.0, 10.0)}


@lru_cache(maxsize=256)
def cached(overrides: tuple, alm_on: bool, housing_feedback: bool, full: bool = False) -> dict:
    return simulate(dict(overrides), alm_on, housing_feedback, full=full)


def clamp(o: dict[str, float]) -> dict[str, float]:
    unknown = sorted(set(o) - set(RANGES))
    if unknown:
        raise ValueError(f"cannot change {', '.join(unknown)}")
    if not all(math.isfinite(x) for x in o.values()):
        raise ValueError("values must be finite numbers")
    return {k: round(min(max(x, RANGES[k][0]), RANGES[k][1]), 6) for k, x in o.items()}
