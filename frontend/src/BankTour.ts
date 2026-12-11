// Guided tour of the bank canvas (Jesse, 30 Nov 2026: 'it is hard for people to understand what I do'). Rebuilt 3 Dec 2026
// as a presenter tour for the Mendel group (they know the housing model): structure first, then one demo per step.
// Every demo outcome named in a text was checked in a run (bank_netlist.simulate) on 3 Dec 2026. It replaces the
// story buttons (1 Crises, 2 Competitor, 3 SOT). Each step sets the scenario (on top of Bank.tsx DEF), the feedback of
// My Bank, the blocks that are open, and whether Play starts. Texts and step values are Claude's choices.
// plots: statement plots the step opens, per box ('bal', 'key', ... for My Bank; 'c:bal' ... for the competitor), by account id
// action: a button in the tour bar ('sotlab' opens the SOT lab)
// cards: plot cards on the canvas the step opens ('d' = a disturbance, 'ibf' = an interbank flow)
export type BankTourStep = { title: string; text: string; params: Record<string, number>; alm?: boolean; open: Record<string, boolean>; play?: boolean; plots?: Record<string, string[]>; cards?: { kind: 'd' | 'ibf' | 'bus'; id: string }[]; action?: { label: string; id: 'sotlab' | 'portlab' } };

// a calm economy: no Covid, no crisis, stable income, no historical subsidy (the ALCO's "historical shocks: off")
const CALM = { covid_scale: 0, funding_cut: 0, premium_pp: 0, income_hist: 0, hist_subsidy: 0, shock_gain: 1 };  // the tour's numbers are for shock strength x1
// the competitor at rest until a choice: the same rates as My Bank, holding its own start Tier 1
const COMP_REST = { competitor: 1, comp_gap_pp: 0, comp_t1_target_pct: 0 };
// the financial crisis alone (other banks withdraw funding, interbank premium up); no Covid, stable income, no subsidies
const CRISIS = { covid_scale: 0, income_hist: 0, hist_subsidy: 0, shock_gain: 1 };
// the competitor as built: 0.3 pp cheaper, Tier 1 target 8%, stronger gains (Bank.tsx DEF)
const COMP = { competitor: 1, comp_desk: 1, shock_gain: 1, comp_gap_pp: 0.3, comp_t1_target_pct: 8 };  // 11 Dec 2026: the defaults are now at rest (gap 0, own start ratio), so the tour sets the 'as built' values itself  // its desk on (the default is open loop since 4 Dec 2026)
// the crisis chain: the disturbance card, funding from other banks, net interest income, Tier 1, NSFR, the mortgage margin
const CRISIS_CARDS: BankTourStep['cards'] = [{ kind: 'd', id: 'd_others' }];
// the crisis is a liquidity shock (3 Dec 2026): funding lost, reserves gone (LCR), central-bank borrowing, house price, Tier 1, NSFR, rate
const CRISIS_PLOTS = { bal: ['interbank', 'cb_borrowing'], inc: ['impairments'], key: ['tier1', 'lcr', 'house_price', 'rate', 'srate'] };
// the price war: both books, My Bank's rate against the competitor's (compare on), its market share, the Mortgages bus card
const PRICE_CARDS: BankTourStep['cards'] = [{ kind: 'bus', id: 'mortgage' }];
const PRICE_PLOTS = { bal: ['mortgages'], key: ['rate'], 'c:bal': ['mortgages'], 'c:key': ['share'] };

export const BANK_TOUR: BankTourStep[] = [
  // ---- structure
  { title: 'From the housing market to the banks', params: { ...CALM }, open: {}, play: true,
    text: 'Left: the CPB agents you know: households and firms on their own, the housing market with housing investors and constructors. Middle: the banks. Right: other banks (the financial sector) and the central bank, which holds the risk-free curve. Each line is a port: a flow f (money per year) and an effort e (its rate). Dots are money. Click a line or an f/e circle to plot it; + opens a box.' },
  { title: 'Inside My Bank: books and statements', params: { ...CALM }, open: { bank: true, tre: true, acc: true, inc: true, cf: true, bal: true, key: true },
    text: 'Banking Operations holds the books as capacitors (mortgages, savings, equity), charged by the flows on the lines. Treasury turns them into the full accounts: income statement, cash flow statement, balance sheet and metrics (Tier 1 capital ratio, NSFR). Click a number to plot it over time.' },
  { title: 'The ALCO and the ALM desk: two control loops', params: { ...CALM }, open: { bank: true, alco: true, tre: true, acc: true, bal: true, desk: true },
    text: 'The ALCO (asset-liability committee) sets the references: the risk appetite (Tier 1 and NSFR targets) and the desired client rates. Σ compares the targets with what Accounting reports; the ALM desk is two PI controllers: Tier 1 → spread, NSFR → funding price (FTP). Out come the three client rates. The switch on the error line opens the loop.' },
  // ---- disturbance, closed vs open loop
  { title: 'Disturbance: a financial crisis, open loop', params: { ...CRISIS }, alm: false, play: true, cards: CRISIS_CARDS,
    open: { bank: true, tre: true, acc: true, inc: true, bal: true, key: true }, plots: CRISIS_PLOTS,
    text: 'The shock starts in the financial sector (red card), in 2008 and 2011–2016: other banks withdraw half their funding (35 → 17.5) and the interbank premium rises. My Bank’s reserves run out (LCR 123% → 0%, central-bank borrowing), it lends less (house prices −7%) and loans go bad: credit losses of 0.27% of loans a year (2009 bad-debt costs). Rates stay fixed, so Tier 1 falls from 13.7% to 11.0%.' },
  { title: 'The same crisis, closed loop', params: { ...CRISIS }, alm: true, play: true, cards: CRISIS_CARDS,
    open: { bank: true, tre: true, acc: true, inc: true, bal: true, key: true }, plots: CRISIS_PLOTS,
    text: 'Feedback on: the desk sees Tier 1 fall and widens its spread: mortgage rate up to 3.77%, savings rate down to 0.90%. Tier 1 stays near 13–14% (lowest 13.0%). The price is paid by households: house prices fall further (−8% at the lowest) and recover later. Liquidity is still not watched: the LCR also hits 0% here (a loop on the LCR is not built).' },
  // ---- the competitor
  { title: 'A competitor with a sharper ALM desk', params: { ...CALM, ...COMP }, alm: true, play: true,
    open: { bank: true, comp: true, 'c:alco': true, 'c:tre': true, 'c:acc': true, 'c:key': true, 'c:desk': true, cmp: true }, plots: { 'c:key': ['rate', 'tier1', 'share'] },
    text: 'Same structure, sharper settings (demo values): a Tier 1 target of 8% (My Bank 13.7%) and 2.5–5× stronger gains. The plots compare it with My Bank: at the start its desk cuts its mortgage rate to 2.39% (My Bank 3.70%) to run its Tier 1 down to 8%; My Bank answers within half a year, and the rates stay close while the Tier 1 gap stays (about 7.9% against 13.7%).' },
  { title: 'Price war: the competitor cuts its rate (open loop)', params: { ...CALM, ...COMP_REST, comp_desk: 0 }, alm: false, cards: PRICE_CARDS,
    open: { bank: true, tre: true, acc: true, bal: true, key: true, comp: true, 'c:alco': true, 'c:tre': true, 'c:acc': true, 'c:bal': true, 'c:key': true, cmp: true }, plots: PRICE_PLOTS,
    text: 'Both banks at rest, same rate; My Bank in open loop. In the competitor’s ALCO box, click − next to Mortgage rate once (−0.25 pp from 1999.5), press Build, then Play. Customers can only leave when their fixed rate ends, and half stay loyal whatever the gap (most borrowers stay with their bank: FCA; the half is a demo value). So the competitor gains year after year: its share from 20% to about 37% in 15 years; My Bank keeps its loyal core.' },
  { title: 'The same price war, closed loop', params: { ...CALM, ...COMP_REST, comp_desk: 0, comp_rm_pp: -0.25 }, alm: true, play: true, cards: PRICE_CARDS,
    open: { bank: true, tre: true, acc: true, bal: true, key: true, comp: true, 'c:tre': true, 'c:acc': true, 'c:bal': true, 'c:key': true, cmp: true }, plots: PRICE_PLOTS,
    text: 'The same −0.25 pp, now with feedback at My Bank. Its desk sees the book shrink and follows (3.70% → about 3.5%): the gap closes and switching almost stops; the competitor’s share rises only to about 25%. Its desk lowers all its rates, so My Bank also wins some loans.' },
  // ---- the mortgage portfolio
  { title: 'The mortgage portfolio: vintages and resets', params: { ...CALM, ...COMP_REST, step_rm_pp: 2 }, alm: false, play: true,
    open: { bank: true, tre: true, acc: true, bal: true, port: true, comp: true, 'c:tre': true, 'c:port': true, cmp: true }, plots: { bal: ['mortgages'] },
    text: 'Each bank’s book is 10 vintages by years to the rate reset; each keeps its coupon. My Bank raises its mortgage rate 2 pp (open loop): only new loans and resets enter at the new rate; the rest ages through the ladder. Rate-sensitive customers leave at their reset; the loyal half stays, so My Bank’s book settles near 45 instead of vanishing.' },
  { title: 'Prepayments: savers repay their mortgage', params: { ...CALM, step_rs_pp: -1 }, alm: false, play: true, cards: [{ kind: 'bus', id: 'mortgage' }, { kind: 'bus', id: 'deposit' }],
    open: { bank: true, alco: true, tre: true, acc: true, bal: true, key: true, port: true }, plots: { bal: ['savings', 'mortgages'], key: ['srate'] },
    text: 'The ALCO (open, in Treasury) cuts My Bank’s savings rate by 1 pp from 1999.5, open loop. Saving now pays less than the mortgage costs, so savers repay part of their mortgage (penalty-free, up to 10% a year). See the Mortgages card, channel 3: prepayments rise from 4.9 to 5.9 a year; the Deposits card and the balance sheet: savings fall (110 → 93): the prepaid money leaves the deposits, and households who earn less interest save less. The bank lends the prepaid money out again, so the mortgage book stays.' },
  { title: 'Falling rates: refinancing and negative convexity', params: { ...CALM, ...COMP_REST, shock_scen: 2 }, alm: false, play: true, action: { label: 'Open the Portfolio lab', id: 'portlab' },
    cards: [{ kind: 'bus', id: 'mortgage' }], open: { bank: true, tre: true, acc: true, inc: true, port: true, comp: true, 'c:tre': true, 'c:port': true, fs: true, cb: true, curve: true }, plots: { inc: ['ii_mortgages'] },
    text: 'All rates fall 2 pp in 1999.5 (EU parallel-down shock; the curve card on the right). Customers with old high coupons refinance, up to the allowance: prepayments (Mortgages card, channel 3) rise from 4.9 to 7.9 a year at My Bank (the competitor’s book too: both portfolio boxes), and the book’s average coupon (portfolio box) falls, so interest income falls with it. The book is worth more than par, but its convexity turns negative: the high coupons leave just when they are worth most.' },
  { title: 'Regulation: the Supervisory Outlier Test (open loop)', params: { ...CALM, ...COMP_REST, shock_scen: 2 }, alm: false, play: true, action: { label: 'Open the SOT lab', id: 'sotlab' },
    open: { bank: true, tre: true, acc: true, inc: true, key: true, port: true, comp: true, 'c:tre': true, 'c:port': true, fs: true, cb: true, curve: true }, plots: { inc: ['nii'], key: ['tier1'] },
    text: 'The supervisor tests the bank as it stands: a rate shock (here parallel down) with no management action, so open loop. The SOT card shows the change in economic value per scenario against Tier 1. Then the other question: how should the bank react? Switch to Closed loop in the toolbar, or open the SOT lab, which runs each shock with each desk open or closed.' },
  // ---- all together
  { title: 'Everything together: 1996–2025', params: { ...COMP }, alm: true, play: true,
    open: { bank: true, tre: true, acc: true, key: true, port: true, comp: true, 'c:tre': true, 'c:acc': true, 'c:key': true, 'c:port': true }, plots: { key: ['tier1', 'house_price'], 'c:key': ['tier1'] },
    text: 'All historical shocks on (income growth, crisis, Covid, subsidies), both banks with their desks in closed loop. One netlist in ngspice: housing market, banks and financial sector move together. Note the competitor: with its thin buffer the crisis takes its Tier 1 below the 6% minimum, while My Bank holds. Open any box, plot any line, or change a CEO choice and press Build.' },
];
