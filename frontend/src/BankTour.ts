// Guided tour of the bank canvas (Jesse, 30 Nov 2026: 'it is hard for people to understand what I do'). It replaces the
// story buttons (1 Crises, 2 Competitor, 3 SOT). Each step sets the scenario (on top of Bank.tsx DEF), the feedback of
// My Bank, the blocks that are open, and whether Play starts. Texts and step values are Claude's choices.
// plots: statement plots the step opens, per box ('bal', 'key', ... for My Bank; 'c:bal' ... for the competitor), by account id
// action: a button in the tour bar ('sotlab' opens the SOT lab)
export type BankTourStep = { title: string; text: string; params: Record<string, number>; alm?: boolean; open: Record<string, boolean>; play?: boolean; plots?: Record<string, string[]>; action?: { label: string; id: 'sotlab' } };

// a calm economy: no Covid, no crisis, stable income, no historical subsidy (the CEO's "historical shocks: off")
const CALM = { covid_scale: 0, funding_cut: 0, premium_pp: 0, income_hist: 0, hist_subsidy: 0 };
// the competitor at rest until a choice: the same rates as My Bank, holding its own start Tier 1
const COMP_REST = { competitor: 1, comp_gap_pp: 0, comp_t1_target_pct: 0 };

export const BANK_TOUR: BankTourStep[] = [
  { title: 'The economy as a circuit', params: { ...CALM }, open: {}, play: true,  // the overview: My Bank closed (30 Nov 2026)
    text: 'Left: the housing market (households, firms, investors, constructors). Middle: the banks. Right: the financial sector, which sets the risk-free rates. Each line is a connection with a flow f (money per year) and an effort e (its price or rate). The moving dots are money. Open any box with the + in its top-right corner (and close it again with −); click a line or an f/e circle to plot it.' },
  { title: 'Inside My Bank', params: { ...CALM }, open: { bank: true, tre: true, acc: true, bal: true, key: true },
    text: 'Banking Operations holds the books. Treasury turns them into statements: the balance sheet and the metrics (Tier 1 capital ratio, NSFR). Click a number in a statement to plot it over time; drag a plot card, close it with ×.' },
  { title: 'The ALM desk and its feedback loop', params: { ...CALM }, open: { bank: true, tre: true, acc: true, bal: true, desk: true },
    text: 'The ALCO sets the targets (Tier 1, NSFR). Σ compares them with what Accounting reports; the ALM desk, two PI controllers, moves the rates on mortgages, savings and firm loans. The switch on the line into the desk opens the loop: the desk then sets its rates without feedback.' },
  { title: 'A second bank', params: { ...CALM, ...COMP_REST }, open: { bank: true, tre: true, acc: true, bal: true, comp: true, 'c:tre': true, 'c:acc': true, 'c:bal': true },
    text: 'The competitor has the same structure. Customers choose by the rate gap: new mortgages, mortgages whose fixed-rate period ends (a tenth of the books each year), firm loans and savings. Each bank also has a CEO: the next step shows it.' },
  { title: 'The CEO: your choices', params: { ...CALM, ...COMP_REST }, open: { bank: true, tre: true, acc: true, bal: true, ceo: true, comp: true },
    text: 'Each bank has a CEO: open it with the + in its CEO box (My Bank’s is open here; the competitor’s is in its own box below). Choose the risk appetite (Tier 1 and NSFR targets), desired rates, the feedback (closed or open loop) and whether the historical shocks are on. Every choice takes effect from the decision year and the whole run follows.' },
  { title: 'Scenario: the competitor raises its mortgage rate', params: { ...CALM, ...COMP_REST, comp_desk: 0 }, alm: true,
    open: { bank: true, ceo: true, tre: true, acc: true, bal: true, key: true, comp: true, 'c:ceo': true, 'c:tre': true, 'c:acc': true, 'c:bal': true, cmp: true },
    plots: { bal: ['mortgages'], key: ['tier1'], 'c:bal': ['mortgages'] },
    text: '1. In the competitor’s CEO box, click + next to Mortgage rate twice: +0.50 pp from 1999.5 (its desk is open loop, so the rate stays). 2. Watch the open plots: borrowers move to My Bank (blue: My Bank, amber: the competitor). 3. In My Bank’s CEO box, switch Feedback between Closed loop and Open loop: control or no control, and compare the books and Tier 1 (click a value for more plots). Press Play to run through time.' },
  { title: 'Regulation: the Supervisory Outlier Test', params: { ...CALM, shock_scen: 2 }, alm: true, action: { label: 'Open the SOT lab', id: 'sotlab' }, open: { bank: true, tre: true, acc: true, bal: true, fs: true, curve: true },
    text: 'A regulatory rate shock (EU rules) moves the market’s risk-free curve: compare My Bank’s rates with the market curve, and the change in value and income per scenario. Then open the SOT lab (button on the right): each shock’s effect on both banks’ books over time, with each desk open or closed loop.' },
];
