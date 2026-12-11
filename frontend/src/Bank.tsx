// "Bank controls" mode (20 Nov 2026, experimental): the ALM Desk is the controller, the government a disturbance.
// Loop and names as in Menkveld (2025), ch. 3: ALCO = reference governor (financial targets), ALM Desk = controller
// (client rates), ALM Reporting = sensor (financial reports), the Economy / digital twin = process.
// The canvas is the main model canvas (ModelMap) in its bank variant: the same Economy box (housing market, CPB
// quadrants and financial sector, agent by agent), with the ALCO, the ALM Desk and ALM Reporting around it.
// Backend: POST api/bank/simulate -> housing/bank_netlist.py (a separate copy of the housing netlist with the bank,
// run in ngspice; the housing model elsewhere on the site is unchanged). Demo values are Claude's choices.
import { useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, LoaderCircle, RotateCcw, Minus, Plus } from 'lucide-react';
import { createPortal } from 'react-dom';
import { api } from './api';
import type { Line } from './Chart';
import { AtContext, BankCtx, ModelMap, readTrace, type BankVariant } from './ModelMap';
import { DeskBoard } from './BankBoards';
import { AltCtx, BankStatements } from './BankStatements';
import { BankBusView } from './BankBusView';
import { SotLab, type LabRun } from './SotLab';
import { PortfolioLab, CoupledView, useCoupled } from './PortfolioLab';
import { LiquidityLab } from './LiquidityLab';
import { ResponseView, type Run } from './ResponseCharts';
import { BANK_TOUR } from './BankTour';
import type { Design } from './Analysis';
import type { MapData, Result, Scenario, Selection } from './types';

type Series = (number | null)[];
interface BankRun {
  ok: boolean; breakdown_year: number | null; t_years: number[]; crisis_years: [number, number] | null; year0: number; result: Result | null;
  price_index: Series; underwater_pct: Series; book_ltv_pct: Series; mortgage_book: Series; tier1_pct: Series; ltf_pct: Series; nsfr_pct: Series; firm_loans: Series; firm_new_loans: Series; subsidy_hist: Series;
  mortgage_rate_pct: Series; savings_rate_pct: Series; ftp_pct: Series; spread_pct: Series; wholesale_funding: Series;
  deposits: Series; equity: Series; new_lending: Series; firm_lending: Series; savings_interest: Series; subsidy: Series; crisis: Series; covid: Series;
  targets: { tier1_pct: number; ltf_pct: number; nsfr_pct: number }; start: { underwater_pct: number; book_ltv_pct: number; mortgage_rate_pct: number; savings_rate_pct: number };
  summary: { min_price_pct: number; max_price_after_crisis_pct: number; max_underwater_pct: number; min_tier1_pct: number; min_nsfr_pct: number; mortgage_rate_range_pct: [number, number] } | null;
}

// Defaults = bank_netlist.BANK_DEFAULTS (demo choices). Ranges = bank_netlist.RANGES.
const DEF = { shock_gain: 1, comp_loyal: 0.5, sec_on: 1, sec_per_pp: 14, sec_rate_beta: 0, tax_pp: 0, tax_year: 5, vat_pp: 0, vat_year: 5, gov_loop: 0, prod_fn: 1, gov_kp: 1.131, gov_ki: 0.666, gov_kd: 2.839, ceo_t1_pp: 0, ceo_nsfr_pp: 0, ceo_c_t1_pp: 0, step_rm_pp: 0, step_rs_pp: 0, step_rf_pp: 0, comp_rm_pp: 0, comp_rs_pp: 0, comp_rf_pp: 0, step_year: 3, comp_desk: 0, comp_t1_target_pct: 0, Kp_c: 0.5, Ki_c: 0.5, Kp_ftp_c: 0.125, Ki_ftp_c: 0.125, funding_cut: 0.5, premium_pp: 1.9, k_rate: 94, Kp_ftp: 0.05, Ki_ftp: 0.05, Kp_s: 0.20, Ki_s: 0.20, uw_mobility: 0.22, theta0: 0.06, sigma_ltv: 0.45, gov_step: 0, gov_year: 5, covid_scale: 1, hist_subsidy: 0, credit_supply: 0.6, k_credit: 110, eta_firm: 0.10, competitor: 0, comp_gap_pp: 0, comp_share_per_pp: 1.0, shock_scen: 0, shock_year: 3, income_hist: 2, desk_nii: 0, alco_nii_pct: 0, t1_floor_pct: 12, nsfr_floor_pct: 115, Kp_nii: 0.1, Ki_nii: 0.1, alco_ftp_pp: 0, alco_s_pp: 0, sec_shock_pct: 0, sec_shock_year: 5, sec_shock_rec: 2, sec_bank_hit: 0, w_follow: 0, comp_desk_nii: 0, Kp_nii_c: 0.1, Ki_nii_c: 0.1, payout: -1 };
type Params = typeof DEF;
// the page starts calm (Jesse, 9 Dec 2026: 'default is shocks off'): DEF keeps the shocks' own sizes for when they are switched on
const START: Params = { ...DEF, covid_scale: 0, funding_cut: 0, premium_pp: 0, income_hist: 0 };
type Key = keyof Params;
const RANGE: Record<Key, [number, number]> = { shock_gain: [1, 5], comp_loyal: [0, 1], sec_on: [0, 1], sec_per_pp: [0, 60], sec_rate_beta: [0, 1], tax_pp: [-10, 10], tax_year: [1, 25], vat_pp: [-10, 10], vat_year: [1, 25], gov_loop: [0, 1], prod_fn: [0, 3], gov_kp: [0, 50], gov_ki: [0.01, 20], gov_kd: [0, 50], ceo_t1_pp: [-4, 4], ceo_nsfr_pp: [-30, 30], ceo_c_t1_pp: [-4, 4], step_rm_pp: [-2, 2], step_rs_pp: [-2, 2], step_rf_pp: [-2, 2], comp_rm_pp: [-2, 2], comp_rs_pp: [-2, 2], comp_rf_pp: [-2, 2], step_year: [1, 25], comp_desk: [0, 1], comp_t1_target_pct: [0, 14], Kp_c: [0, 3], Ki_c: [0, 3], Kp_ftp_c: [0, 1], Ki_ftp_c: [0, 1], funding_cut: [0, 1], premium_pp: [0, 4], k_rate: [1, 900], Kp_ftp: [0, 1], Ki_ftp: [0, 1], Kp_s: [0, 3], Ki_s: [0, 3], uw_mobility: [0, 0.5], theta0: [0.03, 0.10], sigma_ltv: [0.25, 0.6], gov_step: [-20, 20], gov_year: [1, 25], covid_scale: [0, 2], hist_subsidy: [0, 10], credit_supply: [0, 1.5], k_credit: [0, 400], eta_firm: [0, 0.3], competitor: [0, 1], comp_gap_pp: [0, 1], comp_share_per_pp: [0, 3], shock_scen: [0, 6], shock_year: [1, 25], income_hist: [0, 2], desk_nii: [0, 1], alco_nii_pct: [-30, 30], t1_floor_pct: [6, 20], nsfr_floor_pct: [100, 150], Kp_nii: [0, 0.2], Ki_nii: [0, 0.2], alco_ftp_pp: [-2, 2], alco_s_pp: [-2, 2], sec_shock_pct: [0, 80], sec_shock_year: [1, 25], sec_shock_rec: [0.25, 10], sec_bank_hit: [0, 1], w_follow: [0, 1], comp_desk_nii: [0, 1], Kp_nii_c: [0, 0.5], Ki_nii_c: [0, 0.5], payout: [-1, 1] };
// income_hist is always sent: the backend's own default is 0 (flat income), so a default-valued 1 or 2 never reached it (2 Dec 2026)
// keys whose UI default differs from the backend's: always sent (11 Dec 2026: the competitor's gap and Tier 1 target were not,
// so the backend's 0.3 pp cheaper competitor took My Bank's customers and the NII desk widened its margin without end)
const ALWAYS = new Set<string>(['income_hist', 'comp_desk', 'shock_gain', 'comp_gap_pp', 'comp_t1_target_pct']);
const overrides = (p: Params) => Object.fromEntries((Object.keys(DEF) as Key[]).filter(k => ALWAYS.has(k) || Math.abs(p[k] - DEF[k]) > 1e-9)  /* comp_desk: its default (0) differs from the backend's (4 Dec 2026) */.map(k => [k, p[k]]));
const YEAR0 = 0;  // 9 Dec 2026 (Jesse): no calendar in the ALM model, years 0-29 of the run (was 1996.46)

type Compare = 'none' | 'off' | 'blind';
const COMPARE: Record<Compare, { label: string; alm_on: boolean; housing_feedback: boolean; legend: string }> = {
  none: { label: 'Nothing', alm_on: true, housing_feedback: true, legend: '' },
  off: { label: 'Rates frozen', alm_on: false, housing_feedback: true, legend: 'Rates frozen: the bank absorbs the shock (central bank lends the funding gap at a penalty rate)' },
  blind: { label: 'Market blind', alm_on: true, housing_feedback: false, legend: 'Closed loop, but the rate does not reach the housing market' },
};
const C = { now: '#145a32', cmp: '#8a948f', mortgage: '#b9851c', savings: '#1f6fc4', ftp: '#8a948f', target: '#5c6b65', shock: '#c5352a', covid: '#e0782a' };

const pct = (v: number, d = 1) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(d)}%`;
const f = (v: number | null | undefined, d = 1) => v == null ? '–' : v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

// the CEO's choices (Jesse, 30 Nov 2026: their effect in the side panel): the run without them is the baseline
const CEO_KEYS = ['ceo_t1_pp', 'ceo_nsfr_pp', 'alco_nii_pct', 'alco_ftp_pp', 'alco_s_pp', 'ceo_c_t1_pp', 'step_rm_pp', 'step_rs_pp', 'step_rf_pp', 'comp_rm_pp', 'comp_rs_pp', 'comp_rf_pp'] as const;
function useRun(p: Params, alm: boolean, fb: boolean, cmp: Compare, lawCmp = false) {
  const [now, setNow] = useState<BankRun | null>(null), [other, setOther] = useState<BankRun | null>(null), [ceoBase, setCeoBase] = useState<BankRun | null>(null), [alt, setAlt] = useState<BankRun | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current, o = overrides(p);
    setBusy(true);  // at once: Play stays disabled from Build until the new run is in (Jesse, 2 Dec 2026)
    const t = window.setTimeout(() => {
      const c = COMPARE[cmp], same = cmp === 'none' || (c.alm_on === alm && c.housing_feedback === fb);
      const ceoOn = CEO_KEYS.some(k => Math.abs(p[k]) > 1e-9), ob = overrides({ ...p, ...Object.fromEntries(CEO_KEYS.map(k => [k, 0])) } as Params);
      Promise.all([api<BankRun>('/bank/simulate', { overrides: o, alm_on: alm, housing_feedback: fb, full: true }),
        same ? Promise.resolve(null) : api<BankRun>('/bank/simulate', { overrides: o, alm_on: c.alm_on, housing_feedback: c.housing_feedback }),
        ceoOn ? api<BankRun>('/bank/simulate', { overrides: ob, alm_on: alm, housing_feedback: fb }) : Promise.resolve(null),
        // compare the control laws (11 Dec 2026): the same run with My Bank's other desk (NII <-> Tier 1 & NSFR)
        lawCmp ? api<BankRun>('/bank/simulate', { overrides: { ...o, desk_nii: p.desk_nii > 0 ? 0 : 1 }, alm_on: alm, housing_feedback: fb, full: true }) : Promise.resolve(null)])
        .then(([a, b, cb, al]) => { if (mine === turn.current) { setNow(a); setOther(b); setCeoBase(cb); setAlt(al); setError(''); } })
        .catch(e => { if (mine === turn.current) setError((e as Error).message); })
        .finally(() => { if (mine === turn.current) setBusy(false); });
    }, 180);
    return () => clearTimeout(t);
  }, [p, alm, fb, cmp, lawCmp]);
  return { now, other, ceoBase, alt, busy, error };
}

// ---------- chart in calendar years, with the crisis shaded
function BankChart({ title, unit, lines, crisis, height = 230 }: { title: string; unit: string; lines: Line[]; crisis: [number, number] | null; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true; const node = box.current;
    void import('plotly.js-dist-min').then(({ default: Plotly }) => {
      if (!live || !node) return;
      Plotly.react(node, lines.map(l => ({ type: 'scatter', mode: 'lines', name: l.name, x: l.x, y: l.y, connectgaps: false, line: { color: l.color, dash: l.dash ?? 'solid', width: l.width ?? 2.2 }, hovertemplate: `%{y:.2f}<extra>${l.name}</extra>` })), {
        height, margin: { l: 50, r: 10, t: 6, b: 30 }, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)', hovermode: 'x unified', showlegend: false,
        font: { family: 'Inter, system-ui, sans-serif', size: 12, color: '#3c4a45' },
        xaxis: { range: [YEAR0, YEAR0 + 29], dtick: 4, tickformat: 'd', gridcolor: '#e8ece9', zeroline: false },
        yaxis: { title: { text: unit }, gridcolor: '#e8ece9', zerolinecolor: '#aab5b0' },
        shapes: crisis ? [{ type: 'rect', xref: 'x', yref: 'paper', x0: crisis[0], x1: crisis[1], y0: 0, y1: 1, fillcolor: 'rgba(197,53,42,0.06)', line: { width: 0 }, layer: 'below' }] : [],
        annotations: crisis ? [{ x: (crisis[0] + crisis[1]) / 2, y: 0, xref: 'x', yref: 'paper', yanchor: 'bottom', text: 'crisis', showarrow: false, font: { size: 11, color: C.shock } }] : [],
      }, { displayModeBar: false, responsive: true });
    });
    return () => { live = false; };
  }, [lines, unit, height, crisis]);
  return <figure className="chart">{title && <figcaption>{title}</figcaption>}<div ref={box} style={{ minHeight: height }} aria-label={title}/></figure>;
}
function Key_({ items }: { items: { name: string; color: string; dash?: string }[] }) {
  return <div className="bank-legend">{items.map(i => <span key={i.name}><svg width="26" height="8" aria-hidden><line x1="1" y1="4" x2="25" y2="4" stroke={i.color} strokeWidth="2.4" strokeDasharray={i.dash === 'dash' ? '6 4' : i.dash === 'dot' ? '1.5 3.5' : undefined} strokeLinecap="round"/></svg>{i.name}</span>)}</div>;
}

// ---------- controls
function Stepper({ label, value, k, set }: { label: string; value: number; k: Key; set: (k: Key, v: number) => void }) {
  const [lo, hi] = RANGE[k];
  const go = (m: number) => set(k, Math.min(hi, Math.max(lo, value === 0 && m > 1 ? 0.01 : +(value * m).toPrecision(4))));
  return <div className="bk-step"><span>{label}</span><button className="ghost small" aria-label={`${label} weaker`} onClick={() => go(1 / 1.2)}><Minus size={13}/></button><output>{f(value, 3)}</output><button className="ghost small" aria-label={`${label} stronger`} onClick={() => go(1.2)}><Plus size={13}/></button></div>;
}
// the Government's price controller (9 Dec 2026): the thesis's two PID designs, and Kp, Ki, Kd steppers (one click = 20%,
// as the main view's gain steppers)
export const GAINS = { hinf: { gov_kp: 1.131, gov_ki: 0.666, gov_kd: 2.839 }, zn: { gov_kp: 8.18, gov_ki: 3.54, gov_kd: 4.72 } };
export const gainPreset = (p: Record<string, number>) => (Object.keys(GAINS) as ('hinf' | 'zn')[]).find(k => Object.entries(GAINS[k]).every(([g, v]) => Math.abs(p[g] - v) < 1e-6)) ?? 'custom';
function GainSteps({ p, apply }: { p: Params; apply: (x: Partial<Params>) => void }) {
  const row = (k: 'gov_kp' | 'gov_ki' | 'gov_kd', name: string) => <div className="scen-row" key={k}><span>{name}</span><span className="segmented small" role="group" aria-label={name}>
    <button aria-label={`${name} down`} onClick={() => apply({ [k]: Math.max(RANGE[k][0], p[k] / 1.2) } as Partial<Params>)}>−</button>
    <button disabled style={{ minWidth: 52 }}>{p[k].toFixed(p[k] >= 10 ? 1 : 3)}</button>
    <button aria-label={`${name} up`} onClick={() => apply({ [k]: Math.min(RANGE[k][1], p[k] * 1.2) } as Partial<Params>)}>+</button></span></div>;
  return <>{row('gov_kp', 'Kp')}{row('gov_ki', 'Ki')}{row('gov_kd', 'Kd')}</>;
}

function Knob({ label, hint, value, k, step, format, set, tip }: { label: string; hint: string; value: number; k: Key; step: number; format: (v: number) => string; set: (k: Key, v: number) => void; tip?: boolean }) {
  return <label className="slider" title={tip && hint ? hint : undefined}><span className="slider-head"><span>{label}</span><output>{format(value)}</output></span>
    <input type="range" min={RANGE[k][0]} max={RANGE[k][1]} step={step} value={value} aria-label={label} onChange={e => set(k, Number(e.target.value))}/>{!tip && <small>{hint}</small>}</label>;
}
function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="check bk-toggle"><input type="checkbox" checked={on} onChange={e => set(e.target.checked)}/> {label}</label>;
}
type Part = 'desk' | 'reporting' | 'board' | 'others' | 'covid' | 'gov' | 'economy';
function Panel({ part, p, set, alm, setAlm, fb, setFb, run }: { part: Part; p: Params; set: (k: Key, v: number) => void; alm: boolean; setAlm: (v: boolean) => void; fb: boolean; setFb: (v: boolean) => void; run: BankRun | null }) {
  const { result, at } = useContext(AtContext);
  const now = (signal: string, sc = 1) => { const t = result && readTrace(result, signal); return t && t[at] != null ? t[at] * sc : null; };
  switch (part) {
    case 'desk': return <><p className="eyebrow">Controller</p><h3>ALM Desk</h3>
      <p className="muted small">Tracks the ALCO's financial targets with the client rates: two PI controllers. FTP = (mortgage rate + savings rate)/2; spread = mortgage rate − savings rate.</p>
      <Toggle label="Feedback on (closed loop)" on={alm} set={setAlm}/>
      <h4>Liquidity risk: FTP rate</h4><p className="muted small">Raises the FTP when the NSFR (net stable funding ratio) falls below target ({f(run?.targets.nsfr_pct, 0)}%).</p>
      <Stepper label="Kp" value={p.Kp_ftp} k="Kp_ftp" set={set}/><Stepper label="Ki" value={p.Ki_ftp} k="Ki_ftp" set={set}/>
      <h4>Solvency risk: spread</h4><p className="muted small">Raises the spread when the Tier 1 capital ratio falls below target ({f(run?.targets.tier1_pct, 1)}%).</p>
      <Stepper label="Kp" value={p.Kp_s} k="Kp_s" set={set}/><Stepper label="Ki" value={p.Ki_s} k="Ki_s" set={set}/>
      <p className="muted small">One click = 20% stronger or weaker. Open the ALM Desk block (+) for its op-amp breadboard.</p>
      <button className="ghost small" onClick={() => (['Kp_ftp', 'Ki_ftp', 'Kp_s', 'Ki_s'] as Key[]).forEach(k => set(k, DEF[k]))}><RotateCcw size={13}/> Default gains</button></>;
    case 'reporting': return <><p className="eyebrow">Sensor · measured output y</p><h3>ALM Reporting</h3>
      <p className="muted small">Turns the cash flow projections of the bank inside the Economy box into financial reports: the Tier 1 capital ratio (solvency) and the NSFR (liquidity); the loan-to-deposit ratio is reported as well.</p>
      <table className="bk-table"><tbody>
        <tr><td>Mortgages (long)</td><td>{f(now('I(Bk_m)'), 1)}</td></tr><tr><td>Loans (short)</td><td>{f(now('I(Bk_lf)'), 1)}</td></tr>
        <tr><td>Deposits</td><td>{f(now('I(Bk_dep)'), 1)}</td></tr><tr><td>Deposits of other banks</td><td>{f(now('I(Bk_w)'), 1)}</td></tr>
        <tr><td>Equity</td><td>{f(now('I(Bk_e)'), 2)}</td></tr><tr><td>Tier 1</td><td>{f(now('I(Bk_t1)'), 1)}%</td></tr><tr><td>Available stable funding (ASF)</td><td>{f(now('I(Bk_asf)'), 1)}</td></tr><tr><td>Required stable funding (RSF)</td><td>{f(now('I(Bk_rsf)'), 1)}</td></tr><tr><td>NSFR = ASF / RSF</td><td>{f(now('I(Bk_nsfr)'), 1)}%</td></tr><tr><td>Loan-to-deposit</td><td>{f(now('I(Bk_ltf)'), 1)}%</td></tr>
      </tbody></table><p className="muted small">Illustrative units; the mortgage book starts at 100. Values at the canvas's year.</p></>;
    case 'board': return <><p className="eyebrow">Reference governor · reference input r</p><h3>ALCO</h3>
      <p className="muted small">The Asset-Liability Committee sets the financial targets the ALM Desk tracks: here the bank's start values, Tier 1 capital ratio {f(run?.targets.tier1_pct, 1)}% and NSFR {f(run?.targets.nsfr_pct, 0)}%.</p>
      <p className="muted small">Regulatory constraints (Basel III): Tier 1 capital ratio at least 6%, NSFR at least 100%.</p></>;
    case 'others': return <><p className="eyebrow">Disturbance d</p><h3>Other banks</h3>
      <p className="muted small">The crisis comes from outside your bank: other banks withdraw their deposits and charge more. Nothing else is shocked: your bank passes the funding loss on as less new lending to firms and households and, through the ALM desk, as a higher mortgage rate. Timing as the W-shaped financial crisis of the housing model. A funding gap is borrowed from the central bank at a penalty rate.</p>
      <Knob label="Deposits withdrawn" hint="Share of the deposits of other banks that is withdrawn in the crisis." value={p.funding_cut} k="funding_cut" step={0.05} format={x => `${Math.round(x * 100)}%`} set={set}/>
      <Knob label="Interbank premium" hint="Extra cost of what is left of those deposits, at the crisis peak. 1.9 pp: 3-month EURIBOR over EONIA swap, Oct 2008 (ECB Financial Stability Review, Dec 2008)." value={p.premium_pp} k="premium_pp" step={0.25} format={x => `+${f(x, 2)} pp`} set={set}/>
      <Knob label="Lending cut per 1% funding lost" hint="Credit supply: % less new lending (firms and mortgages) per 1% of funding (savings + deposits of other banks) your bank has lost. 0.6: Khwaja & Mian (2008), American Economic Review 98(4), Pakistan 1998; applying it to a Dutch bank is an assumption." value={p.credit_supply} k="credit_supply" step={0.1} format={x => `${f(x, 1)}%`} set={set}/>
      {/* B3 (M. Mendel): a competitor bank with sharper mortgage rates, more funding from other banks, a thinner buffer */}
      <Knob label="Competitor bank" hint="A second bank competing for the same households: sharper mortgage rates, funded more by other banks, a thinner capital buffer. Its values are illustrative, not calibrated. Off by default." value={p.competitor} k="competitor" step={1} format={x => x ? 'on' : 'off'} set={set}/>
      {p.competitor > 0 && <><Knob label="Competitor's rate below yours" hint="0 = the same rate as yours (at rest); the old example was 0.3 pp." value={p.comp_gap_pp} k="comp_gap_pp" step={0.05} format={x => `${f(x, 2)} pp`} set={set}/>
      <Knob label="Market share per pp rate gap" hint="Share of new and resetting mortgages that moves per pp of rate gap, at the start. 1.0 = 10% per 0.1 pp (README example). Each year 1/10 of the books reaches the end of its fixed-rate period and chooses a bank again." value={p.comp_share_per_pp} k="comp_share_per_pp" step={0.1} format={x => `${f(x * 10, 0)}% per 0.1 pp`} set={set}/></>}</>;
    case 'covid': return <><p className="eyebrow">Disturbance d</p><h3>Covid shock</h3>
      <p className="muted small">The housing netlist's own Covid shock at the firms, as in the main model (year 24, fading over about 8 years).</p>
      <Knob label="Size of the Covid shock" hint="× 1 as in the main model; 0 switches it off." value={p.covid_scale} k="covid_scale" step={0.1} format={x => `× ${f(x, 1)}`} set={set}/>
      <Knob label="Income path" hint="2: stable growth at the historical average, 1.53% a year (default with the historical shocks). 1: CBS historical income (house prices follow CBS better: correlation 0.66 against 0.29). 0: flat, no growth (the economy at rest; used by the SOT)." value={p.income_hist} k="income_hist" step={1} format={x => x >= 1.5 ? 'stable 1.53%/yr' : x >= 0.5 ? 'historical' : 'flat'} set={set}/></>;
    case 'gov': return <><p className="eyebrow">Disturbance d</p><h3>Government</h3>
      <p className="muted small">Here the government does not control: its owner-occupied subsidy is a change the desk has to live with. The historical path of the main model, plus an optional step.</p>
      <Knob label="Historical subsidy" hint="The owner-occupied subsidy path of the main model; 0 switches it off." value={p.hist_subsidy} k="hist_subsidy" step={0.5} format={x => `× ${f(x, 1)}`} set={set}/>
      <Knob label="Subsidy change" hint="Step in the owner-occupied subsidy (model units)." value={p.gov_step} k="gov_step" step={1} format={x => `${x > 0 ? '+' : ''}${f(x, 0)}`} set={set}/>
      <Knob label="From" hint="When the step starts (half a year to build up)." value={p.gov_year} k="gov_year" step={0.5} format={x => `year ${(YEAR0 + x).toFixed(1)}`} set={set}/>
      <p className="muted small">The subsidy holds every tax advantage of owning, the mortgage interest deduction too (CPB).</p></>;
    default: return <><p className="eyebrow">System</p><h3>Economy</h3>
      <p className="muted small">The housing netlist of the rest of the site (a separate copy) with the bank added. The desk's mortgage rate replaces its fixed interest-rate input; the savings rate drives its savings interest.</p>
      <Toggle label="Mortgage rate reaches the housing market" on={fb} set={setFb}/>
      <Knob label="Strength of the rate channel" hint="Multiplies the netlist's own rate effect (×1: +1 pp gives only −0.1%). 110: +2.5 pp mortgage rate gives about −14% house price after five years, as DNB Analysis 'Borrowing capacity and house prices' (2023) finds." value={p.k_rate} k="k_rate" step={1} format={x => `× ${f(x, 0)}`} set={set}/>
      <Knob label="Strength of the credit channel" hint="How much tighter lending lowers house prices. 110: 0.75% lower price per 1% less mortgage debt in the long run, as DNB Occasional Studies 13-2 (2015) finds for a lower LTV limit." value={p.k_credit} k="k_credit" step={5} format={x => f(x, 0)} set={set}/>
      <Knob label="Owners that move per year" hint="Movers repay and borrow again at today's value." value={p.theta0} k="theta0" step={0.005} format={x => `${f(x * 100, 1)}%`} set={set}/>
      <Knob label="Underwater owners move less" hint="ESB 2017: 22% less." value={p.uw_mobility} k="uw_mobility" step={0.01} format={x => `${Math.round(x * 100)}% less`} set={set}/>
      <Knob label="Firms borrow less when the loan rate rises" hint="Fewer new loans per percentage point above the start rate." value={p.eta_firm} k="eta_firm" step={0.01} format={x => `${Math.round(x * 100)}% per pp`} set={set}/>
      <Knob label="Spread of loan-to-value" hint="Sets the underwater share (17% at the start)." value={p.sigma_ltv} k="sigma_ltv" step={0.01} format={x => f(x, 2)} set={set}/></>;
  }
}

/** Values at the canvas's own time cursor, for the breadboards of the desk and the reporting. */
function useLive(): Record<string, number | null> {
  const { result, at } = useContext(AtContext);
  const v = (signal: string, sc = 1) => { const t = result && readTrace(result, signal); return t && t[at] != null ? t[at] * sc : null; };
  const first = (signal: string) => (result && readTrace(result, signal)?.[0]) ?? null;   // the start value (11 Dec 2026: FTP₀, s₀, NII₀ on the breadboard)
  const dd = (sig: string) => { const a = v(sig), f = v('I(Bk_ftp)'); return a == null || f == null ? null : a - f; };  // the curve's move at that maturity
  return { ftp: v('I(Bk_ftp)'), s: v('I(Bk_s)'), rm: v('I(Bk_rm)'), rs: v('I(Bk_rs)'), t1: v('I(Bk_t1)'), ltf: v('I(Bk_ltf)'), nsfr: v('I(Bk_nsfr)'), dep: v('I(Bk_dep)'), eq: v('I(Bk_e)'), rf: v('I(Bk_rf)'), d30: dd('I(Bk_ftp30)'), d10: dd('I(Bk_ftp10)'), dsh: dd('I(Bk_ftp_on)'), t1Short: v('I(Bk_t1_short)'), nsfrShort: v('I(Bk_nsfr_short)'),
    ftp0: first('I(Bk_ftp)'), s0: first('I(Bk_s)'), nii: v('Ledger:nii'), nref: v('Bank_target_nii'), nii0: first('Ledger:nii') };
}
function LiveDesk({ p, alm }: { p: Params; alm: boolean }) { return <DeskBoard K={p} v={useLive()} alm={alm}/>; }

// The bank netlist on the same model map (bank_netlist.lines): its disturbances, the desk's control signals and the
// components inside the netlist bank. The desk's rates enter the bank (Jesse, 20 Nov 2026): u1 ends on the mortgage-rate
// source (was the fixed Interest_Rates input), u2 on B2 (savings interest). Added to the bank's drawing: the
// endogenous mortgage book (was I§Mortgages), deposits and equity (capacitors with their behavioural sources) and the
// Tier 1 and loans/funding read-outs. Positions are in the free part of the bank layout (1100 x 700), Claude's choice.
const RENAME: Record<string, { name: string; type?: string; role: string; trace?: string }> = {
  'Interest_Rates': { name: 'B§Mortgage_rate_ALM', type: 'bi2', role: 'Netlist: B§Mortgage_rate_ALM (on the nodes of the old fixed Interest_Rates input), I = 0.01033 + 110·(book-average coupon − its start)/6: the rate the housing market feels, ×110 so that +2.5 pp gives about −14% house price after five years (DNB 2023). Two elements drain the investors\' node with it: B§Mortgage_interest, the interest households really pay (0.01033 × coupon ÷ start coupon × debt: the money that reaches the banks), and B§Rate_channel, the rest (a calibrated price effect, no money to the banks).', trace: 'I(Bk_rm)' },
  'I§Mortgages': { name: 'B§Mortgages', type: 'bi2', role: 'Netlist: B§Mortgages (replaces the outside input I§Mortgages), I = (θ·V·ℓ − θ·M − M/60)/6. New mortgages: movers repay and borrow again at today\'s house value, within LTV and LTI limits; the netlist\'s Mortgage_debt integrates it.' },
  'B2': { name: 'B2', role: 'Netlist: B2, I = 5 × (savings rate × deposits of both banks) ÷ (start savings rate × start deposits): the savings interest the banks pay, scaled to the netlist\'s 5 at the start.' },
  'B§Mortgage_interest': { name: 'B§Mortgage_interest', role: 'Netlist: B§Mortgage_interest, I = mortgage debt × 0.01033 × (book-average coupon ÷ its start): what households pay the banks. The calibrated price effect of the rate is a separate element, B§Rate_channel.' },
  'I8': { name: 'B§Firm_loans', type: 'bi2', role: 'Netlist: B§Firm_loans (on the nodes of the old I8), I = 30·(1 − 15%·(1 − firm credit/30))·(1 − 10% per pp the firm-loan rate u₃ is above its start, 3.21%). New loans to firms through the firm-loan port; firm credit is the netlist\'s own crisis path.', trace: 'I(Firm_loans)' },
  'B5': { name: 'B5', role: 'Netlist: B5, I = 10 × (loans × loan rate) ÷ (start loans × start loan rate), both banks: the loan interest firms pay. The thesis netlist\'s drift +0.001·∫I1 is left out here: the banks\' books set the loans.' },
};
const added = (name: string, type: string, pins: number[][], role: string, trace: string, state = 'active') =>
  ({ name, a: '', b: '', value: '', state, type, role, pins, agent: 'bank', flows: [] as string[], trace, netlist: '' });
const BANK_PARTS = [
  added('B§Deposit_flow', 'bi2', [[875, 190], [875, 110]], 'Netlist: B§Deposit_flow, I = (D* − D)/1 year with D* = 110·(1 + 5.4% per pp the savings rate moves against the market rate) + what the households save beyond their start flow (the savings port I(L8), accumulated), − savings used to prepay. Charges the deposits capacitor.', 'I(Deposit_flow)'),
  added('C§Deposits', 'cap', [[985, 110], [985, 190]], 'Netlist: B§bk_Dep = 110 + idt(I(Deposit_flow))/6. Deposits D: the integral of the inflow (in ngspice an idt is a capacitor charged by that current).', 'I(Bk_dep)'),
  added('B§Net_interest', 'bi2', [[875, 350], [875, 270]], 'Netlist: B§Net_interest, I = NII − impairments (0.4%·underwater share·mortgages; 27 bp·crisis intensity·all loans) − dividend. Each line is its own source (B§bk_ii_m, B§bk_ie_s, ...); the statements read them. Charges the equity capacitor.', 'I(Net_interest)'),
  added('C§Equity', 'cap', [[985, 270], [985, 350]], 'Netlist: B§bk_E = 8.5 + idt(I(Net_interest))/6. Equity E, the Tier 1 capital.', 'I(Bk_e)'),
  added('B§Firm_book_flow', 'bi2', [[875, 530], [875, 450]], 'Netlist: B§Firm_book_flow, I = new firm loans (B§Firm_loans) − repayment (firm loans / 1.33 years). Charges the firm-loan capacitor.', 'I(Firm_book_flow)'),
  added('C§Firm_loans', 'cap', [[985, 450], [985, 530]], 'Netlist: B§bk_Lf = 40 + idt(I(Firm_book_flow))/6. Firm loans: a short book (1.33 years at the start).', 'I(Bk_lf)'),
  added('B§Tier_1', 'bi2', [[360, 120], [480, 120]], 'Read-out, netlist: B§bk_t1 = equity / risk-weighted assets, with RWA = mortgages·12%·(LTV/LTV₀)² + firm loans. Measured by ALM Reporting.', 'I(Bk_t1)', 'readout'),
  added('B§Loans_funding', 'bi2', [[360, 220], [480, 220]], 'Read-out, netlist: B§bk_nsfr = ASF / RSF (net stable funding ratio, Basel III). ASF, available stable funding (B§bk_asf) = 90%·deposits + 100%·equity + 0%·deposits of other banks (short-term interbank funding, Basel 0%). RSF, required stable funding (B§bk_rsf) = 65%·mortgages + 50%·firm loans. Measured by ALM Reporting.', 'I(Bk_nsfr)', 'readout'),
];
const BANK_WIRES = [[875, 110, 985, 110], [875, 190, 985, 190], [875, 270, 985, 270], [875, 350, 985, 350], [875, 450, 985, 450], [875, 530, 985, 530]];
// The loop signals' cards in bank mode (they replace the housing ones: house price, construction payments, ...).
// Traces from bank_netlist.simulate: ratios and rates ×100, so in % (errors in percentage points).
const BANK_LOOP: NonNullable<MapData['loop']> = {
  // channel 1 = solvency (Tier 1 capital ratio, spread), channel 2 = liquidity (NSFR, FTP rate)
  y_reference: { label: 'Tier 1 target', title: 'Reference input r₁ · Tier 1 target', signal: 'Bank_target_t1', unit: '%', color: '#2b6599', dock: { kind: 'signal', id: 'y_reference' } },
  r_nsfr: { label: 'NSFR target', title: 'Reference input r₂ · NSFR target', signal: 'Bank_target_nsfr', unit: '%', color: '#2b6599', dock: { kind: 'signal', id: 'y_reference' } },
  y_error: { label: 'Tier 1 deviation', title: 'Control error e₁ · Tier 1 target − Tier 1', signal: 'Bank_dev_t1', unit: '% points', color: '#1f2a26', dock: { kind: 'agent', id: 'controller' } },
  e_nsfr: { label: 'NSFR deviation', title: 'Control error e₂ · NSFR target − NSFR', signal: 'Bank_dev_nsfr', unit: '% points', color: '#1f2a26', dock: { kind: 'agent', id: 'controller' } },
  x1: { label: 'Assets', title: 'State x₁ · Assets', signal: 'I(Bk_m)', unit: 'model units', color: '#b9851c', pair: { first: 'mortgages', signal: 'I(Bk_lf)', label: 'firm loans', color: '#2e7d32' }, third: { signal: 'I(Bk_v)', label: 'home value', color: '#8a948f' }, note: 'Home value gives the loan-to-value (LTV).', dock: { kind: 'sensor', id: '' } },
  x2: { label: 'Liabilities & equity', title: 'State x₂ · Liabilities & equity', signal: 'I(Bk_dep)', unit: 'model units', color: '#1f6fc4', pair: { first: 'deposits', signal: 'I(Bk_w)', label: 'other banks', color: '#c0392b' }, third: { signal: 'I(Bk_e)', label: 'equity', color: '#5c6b65' }, dock: { kind: 'sensor', id: '' } },
  y_price: { label: 'Tier 1 ratio', title: 'Tier 1 capital ratio', note: 'Equity ÷ risk-weighted assets. Mortgages 12–45% by LTV (DNB), firm loans 100% (Basel).', signal: 'I(Bk_t1)', unit: '%', color: '#3f9a1f', dock: { kind: 'sensor', id: '' } },
  y_nsfr: { label: 'NSFR', title: 'Net Stable Funding Ratio', note: 'Available ÷ required stable funding (Basel III). ASF: equity 100%, deposits 90%, other banks 0%. RSF: mortgages 65%, firm loans 50%.', signal: 'I(Bk_nsfr)', unit: '%', color: '#3f9a1f', dock: { kind: 'sensor', id: '' } },
};
function patchMap(m: MapData): MapData {
  const ren = (n: string) => RENAME[n]?.name ?? n;
  const flows = m.flows.map(fl => ({ ...fl, chain: fl.chain.map(ren) })).map(fl => fl.id === 'owner_subsidy' ? { ...fl, label: 'Mortgage rate', short: 'u₁ Mortgage rate', signal: 'I(Bk_rm)', description: 'Client rate set by the ALM Desk: FTP + spread/2. Enters the bank at the mortgage-rate source, which drives the mortgage interest.' }
    : fl.id === 'rental_subsidy' ? { ...fl, label: 'Savings rate', short: 'u₂ Savings rate', signal: 'I(Bk_rs)', description: 'Client rate set by the ALM Desk: FTP − spread/2. Enters the bank at B2, the savings interest.' } : fl);
  const elements = [...m.elements.map(e => RENAME[e.name] && e.agent === 'bank' ? { ...e, name: RENAME[e.name].name, type: RENAME[e.name].type ?? e.type, role: RENAME[e.name].role, trace: RENAME[e.name].trace ?? e.trace } : e), ...BANK_PARTS];  // B§Credit_conditions removed 7 Dec 2026 (no counterparty)
  // prepayments (Jesse, 2 Dec 2026): the third channel on the mortgage bus, households → banks; from the banks' statements
  // (no netlist current of its own: the housing model's book flow is net of it), ports between the mortgage pair
  flows.push({ ...m.flows.find(f => f.id === 'mortgages')!, id: 'prepayments', label: 'Prepayments', short: 'Prepayments', source: 'investors', target: 'bank', signal: 'Ledger:prepay_total', chain: [],
    description: 'Principal paid back before it is due: from savings (penalty-free part), refinancing (rate incentive, up to the allowance) and movers who do not port their loan.' });
  const addPort = (l: MapData['layouts'][string], p: number[], q: number[]) => ({ ...l, ports: { ...l.ports, prepayments: p }, returns: { ...l.returns, prepayments: q } });
  m = { ...m, layouts: { ...m.layouts, investors: addPort(m.layouts.investors, [1200, 200], [1200, 224]), bank: addPort(m.layouts.bank, [0, 320], [0, 344]) } };
  const bank = m.layouts.bank;
  const layouts = { ...m.layouts, bank: { ...bank, wires: [...bank.wires, ...BANK_WIRES], grounds: [...bank.grounds, [930, 190], [930, 350], [930, 530]],
    // the desk's two rates enter the bank from the top and run to their sources
    signals: [{ flow: 'owner_subsidy', path: [[600, 0], [600, 140], [662, 140]] }, { flow: 'rental_subsidy', path: [[625, 0], [625, 415], [420, 415], [420, 560], [372, 560]] }] } };
  const covid = m.disturbances.find(d => d.id === 'd_covid');
  return { ...m, flows, elements, layouts, loop: BANK_LOOP, controller: { label: 'ALM Desk', description: 'Your bank\'s ALM Desk: tracks the ALCO\'s targets with a PI controller on the FTP rate (liquidity risk) and one on the spread (solvency risk). Its two client rates enter the bank.' },
    disturbances: [...(covid ? [covid] : []),
      { id: 'd_others', label: 'Financial crisis at other banks: deposits withdrawn, premium up', signal: 'I(Bk_w)', unit: 'units', target: 'bank', element: 'B§Firm_loans' },
      { id: 'd_gov', label: 'Government subsidy (step, or the controller in closed loop)', signal: 'I(Bk_gov_sub)', unit: 'model units', target: 'households', element: 'I§Owner_occupied_subsidies' }] };
}
const DESIGN: Design = { K: [0, 0, 0], filtered: true, settling: 4, overshoot: 25 };

export function BankMode() {
  const [p, setP] = useState<Params>(START);
  // open loop by default (4 Dec 2026, Jesse)
  const [alm, setAlm] = useState(false), [fb, setFb] = useState(true), [cmp, setCmp] = useState<Compare>('off'), [lawCmp, setLawCmp] = useState(false);
  const [scen, setScen] = useState(false), [side, setSide] = useState(false), [busSlot, setBusSlot] = useState<HTMLElement | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null), [lab, setLab] = useState(false), [plab, setPlab] = useState(false), [llab, setLlab] = useState(false);
  // welcome pop-up on every visit (Jesse, 30 Nov 2026), as the government mode's; ?welcome=0 skips it (the browser checks)
  const [welcome, setWelcome] = useState(() => new URLSearchParams(location.search).get('welcome') !== '0');
  useEffect(() => { setSlot(document.getElementById('bank-top-slot'));
    // the canvas starts right below the top bar, whatever its height
    const bar = document.querySelector<HTMLElement>('.topbar'); if (!bar) return;
    const fit = () => document.documentElement.style.setProperty('--top-h', `${bar.offsetHeight}px`); fit();
    const ro = new ResizeObserver(fit); ro.observe(bar); return () => ro.disconnect(); }, []);
  const [view, setView] = useState<'bus' | 'loop'>(() => new URLSearchParams(location.search).get('view') === 'loop' ? 'loop' : 'bus');  // bus view (bank in the middle) or the control-loop view
  const openLoop = useCallback(() => setView('loop'), []);
  const loopUrl = useMemo(() => new URLSearchParams(location.search).get('view') === 'loop', []);
  // An SOT rate shock runs alone (Jesse, 27 Nov 2026): picking a shock switches Covid and the crisis off, "no shock"
  // brings them back, and switching a crisis on clears the shock.
  const CRISIS = { covid_scale: 0, funding_cut: 0, premium_pp: 0, income_hist: 0 };  // and a calm (stable) income path
  const set = (k: Key, v: number) => setP(x => {
    if (k === 'shock_scen') return v > 0 ? { ...x, ...CRISIS, shock_scen: v }
      : { ...x, shock_scen: 0, covid_scale: DEF.covid_scale, funding_cut: DEF.funding_cut, premium_pp: DEF.premium_pp, income_hist: DEF.income_hist };
    if ((k === 'covid_scale' || k === 'funding_cut' || k === 'premium_pp' || k === 'income_hist') && v > 0) return { ...x, [k]: v, shock_scen: 0 };
    return { ...x, [k]: v }; });
  // The story for the demo (Jesse, 26 Nov 2026): 1 Covid and the financial crisis on My Bank; 2 the same shocks with a
  // competitor (its own, more aggressive desk); 3 the Supervisory Outlier Test (no Covid, no crisis; a rate shock).
  const [story, setStoryRaw] = useState(0), [labCap, setLabCap] = useState('');
  // the guided tour (30 Nov 2026, replaces the three story buttons): step k sets its scenario; 0 leaves the tour (scenario stays)
  const setStory = useCallback((k: number) => { setStoryRaw(k); setDraft({ p: {} }); if (k < 1 || k > BANK_TOUR.length) return;
    const t = BANK_TOUR[k - 1]; setP({ ...DEF, ...t.params } as Params); setAlm(t.alm ?? false); }, []);
  const toCanvas = useCallback((r: LabRun) => { setP({ ...DEF, ...r.overrides } as Params); setAlm(r.alm); setLabCap(r.caption); setStoryRaw(99); setLab(false); }, []);
  // CEO choices are staged (Jesse, 2 Dec 2026): they run only when Build is pressed, and Play waits for that run
  const [draft, setDraft] = useState<{ p: Partial<Params>; alm?: boolean }>({ p: {} });
  const pending = Object.keys(draft.p).length > 0 || draft.alm !== undefined;
  const draftRef = useRef(draft); draftRef.current = draft;
  const build = useCallback(() => { const d = draftRef.current; (Object.entries(d.p) as [Key, number][]).forEach(([k, v]) => set(k, v)); if (d.alm !== undefined) setAlm(d.alm); setDraft({ p: {} }); }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  const ctl = useMemo(() => ({ p: { ...p, ...draft.p } as unknown as Record<string, number>, set: (k: string, v: number) => setDraft(d => ({ ...d, p: { ...d.p, [k]: v } })),
    alm: draft.alm ?? alm, setAlm: (v: boolean) => setDraft(d => ({ ...d, alm: v })), def: DEF as unknown as Record<string, number>, pending, build, setNow: (k: string, v: number) => set(k as Key, v), lawCmp, setLawCmp }), [p, alm, draft, pending, build, lawCmp]);  // eslint-disable-line react-hooks/exhaustive-deps
  const { now, other, ceoBase, alt, busy, error } = useRun(p, alm, fb, cmp, lawCmp);
  // the Mortgage portfolio box on the canvas (Jesse, 2 Dec 2026): open, the side panel values the book at the cursor with
  // the housing market and the desk in the future paths (same scenario as the canvas, incl. the CEO's choices)
  const [pfYear, setPfYear] = useState<number | null>(null);
  const onPortfolio = useCallback((y: number | null) => { setPfYear(y); }, []);   // the panel opens only on a click (Jesse, 9 Dec 2026)
  const pfVal = pfYear == null ? null : Math.min(Math.max(Math.round((pfYear - YEAR0) * 2) / 2, 1), 28.5);
  const { cp, cbusy, cerr } = useCoupled(pfVal == null ? null : { overrides: overrides(p), alm_on: alm, housing_feedback: fb, val_year: pfVal });
  // the side panel stays closed until it is clicked (Jesse, 9 Dec 2026: 'leave the panel closed unless someone clicks on it')
  const dirty = JSON.stringify(p) !== JSON.stringify(START) || !alm || !fb;
  const panel = (part: Part) => <Panel part={part} p={p} set={set} alm={alm} setAlm={setAlm} fb={fb} setFb={setFb} run={now}/>;
  const variant: BankVariant = {
    desk: <LiveDesk p={p} alm={alm}/>, sensor: <BankStatements/>, patch: patchMap,
    inspect: (s: Selection) => {
      // every loop line opens a bank panel (the housing inspector would show house price, construction, ...)
      const part: Part | null = s.kind === 'agent' && s.id === 'controller' ? 'desk' : s.kind === 'sensor' ? 'reporting' : s.kind === 'signal' && s.id === 'y_reference' ? 'board'
        : s.kind === 'signal' && s.id === 'y_error' ? 'desk' : (s.kind === 'signal' && (s.id === 'y_price' || s.id === 'y_yoy')) || (s.kind === 'flow' && s.id === 'houses') ? 'reporting'
        : s.kind === 'agent' && s.id === 'system' ? 'economy'
        : s.kind === 'signal' && s.id === 'd_others' ? 'others' : s.kind === 'signal' && s.id === 'd_covid' ? 'covid' : s.kind === 'signal' && s.id === 'd_gov' ? 'gov'
        : s.kind === 'shocks' ? 'others' : null;
      return part ? <div className="bank-inspector">{panel(part)}{s.kind === 'shocks' && <>{panel('covid')}{panel('gov')}</>}</div> : null;
    },
  };
  const scenario = useMemo(() => now?.result ? { ...now.result.scenario, feedback: alm, covid_scale: p.covid_scale } as Scenario : null, [now, alm, p.covid_scale]);

  const charts = useMemo(() => {
    if (!now) return null;
    const X = (r: BankRun) => r.t_years.map(t => +(t + r.year0).toFixed(2));
    const L = (r: BankRun, k: keyof BankRun, name: string, color: string, dash?: string, width?: number): Line => ({ name, x: X(r), y: r[k] as number[], color, dash, width });
    const T = (v: number, name: string): Line => ({ name, x: [YEAR0, YEAR0 + 29], y: [v, v], color: C.target, dash: 'dash', width: 1.3 });
    const both = (k: keyof BankRun, name: string) => [...(other ? [L(other, k, `${name}, ${COMPARE[cmp].label.toLowerCase()}`, C.cmp, 'dash')] : []), L(now, k, name, C.now)];
    return {
      price: both('price_index', 'House price'), uw: both('underwater_pct', 'Underwater'),
      rates: [...(other ? [L(other, 'mortgage_rate_pct', `Mortgage rate, ${COMPARE[cmp].label.toLowerCase()}`, C.cmp, 'dash')] : []), L(now, 'mortgage_rate_pct', 'Mortgage rate', C.mortgage), L(now, 'savings_rate_pct', 'Savings rate', C.savings), L(now, 'ftp_pct', 'FTP', C.ftp, 'solid', 1.2)],
      t1: [...both('tier1_pct', 'Tier 1'), T(now.targets.tier1_pct, 'Target')], ltf: [...both('nsfr_pct', 'NSFR'), T(now.targets.nsfr_pct, 'Target')],
      dist: [{ name: 'Deposits of other banks withdrawn', x: X(now), y: now.wholesale_funding.map(w => w == null ? null : 100 * (30 - w) / 30) as number[], color: C.shock }, { name: 'Covid shock', x: X(now), y: now.covid.map(c => c == null ? null : 100 * c / 80) as number[], color: C.covid }, { name: 'Historical subsidy', x: X(now), y: now.subsidy_hist.map(v => v == null ? null : 100 * v / 24.01) as number[], color: C.savings }],
      crisis: now.crisis_years ? [now.crisis_years[0] + now.year0, now.crisis_years[1] + now.year0] as [number, number] : null,
    };
  }, [now, other, cmp]);

  const s = now?.summary, o = other?.summary;
  const tag = cmp === 'off' ? 'rates frozen' : 'market blind';
  const sentence = s && now?.ok ? (alm && fb ? `With the desk on, the house price falls to ${pct(s.min_price_pct)}${o && other?.ok ? ` (${tag}: ${pct(o.min_price_pct)})` : ''} and peaks at ${pct(s.max_price_after_crisis_pct)} after the crisis (rebound${p.covid_scale ? ' and Covid boom' : ''}). The bank's Tier 1 never falls below ${f(s.min_tier1_pct, 1)}%${o && other?.ok ? ` (${tag}: ${f(o.min_tier1_pct, 1)}%)` : ''}.`
    : `House price at its lowest ${pct(s.min_price_pct)}; Tier 1 never below ${f(s.min_tier1_pct, 1)}%; mortgage rate ${f(s.mortgage_rate_range_pct[0], 2)}–${f(s.mortgage_rate_range_pct[1], 2)}%.`) : '';
  const broken = [now, other].filter((r): r is BankRun => !!r && !r.ok);
  const legend = [{ name: alm ? (fb ? 'Closed loop' : 'Closed loop, market blind') : 'Open loop (rates without feedback)', color: C.now }, ...(other ? [{ name: COMPARE[cmp].legend, color: C.cmp, dash: 'dash' }] : [])];

  // The scenario panel (Jesse, 7 Dec 2026: much smaller): shocks on/off; on, historical or steps, each disturbance with
  // the same choices as the housing model's pickers; and the competitor bank. The model's tuning knobs left this panel.
  const apply = (patch: Partial<Params>) => setP(x => ({ ...x, ...patch }));
  const CALM_P: Partial<Params> = { covid_scale: 0, funding_cut: 0, premium_pp: 0, income_hist: 0, hist_subsidy: 0, gov_step: 0 };
  const stepOn = p.gov_step !== 0;
  // the Shocks switch is its own state (Jesse, 9 Dec 2026): a subsidy step back at 0 does not close it, and switching it on
  // starts with every shock at none, to be picked one by one. A tour or lab run that sets a shock opens it.
  const anyShock = stepOn || p.covid_scale > 0 || p.funding_cut > 0 || p.premium_pp > 0 || p.hist_subsidy > 0 || p.income_hist > 0;
  const [shocksOn, setShocksOn] = useState(false), [mode, setMode] = useState<'historical' | 'steps'>('historical');
  useEffect(() => { if (anyShock) setShocksOn(true); }, [anyShock]);
  useEffect(() => { if (stepOn) setMode('steps'); }, [stepOn]);
  const pick = (label: string, value: string, opts: [string, string][], on: (v: string) => void, hint?: string) => <label className="scen-row" title={hint}><span>{label}</span>
    <select value={value} aria-label={label} onChange={e => on(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
  const seg = (label: string, on: boolean, set2: (v: boolean) => void) => <div className="scen-row"><span>{label}</span><span className="segmented small" role="group" aria-label={label}>
    <button className={!on ? 'active' : ''} aria-pressed={!on} onClick={() => set2(false)}>Off</button><button className={on ? 'active' : ''} aria-pressed={on} onClick={() => set2(true)}>On</button></span></div>;
  const left = <div className="bank-left scen-compact">
    <div className="left-head"><h3>Scenario</h3>{dirty && <button className="ghost small" onClick={() => { setP(START); setMode('historical'); setShocksOn(false); setDraft({ p: {} }); }}><RotateCcw size={14}/> Reset</button>}</div>
    {seg('Shocks', shocksOn, v => { setShocksOn(v); if (!v) apply(CALM_P); })}
    {/* four drop-downs, no Type (Jesse, 9 Dec 2026): each shock picked on its own; a subsidy step shows its size and year */}
    {shocksOn && <>
      {pick('Financial crisis', p.funding_cut > 0 || p.premium_pp > 0 ? 'hist' : 'none', [['none', 'None'], ['hist', 'From year 11']], v => apply(v === 'hist' ? { funding_cut: DEF.funding_cut, premium_pp: DEF.premium_pp, shock_scen: 0 } : { funding_cut: 0, premium_pp: 0 }), 'A fictional crisis: other banks withdraw half their funding and charge 1.9 pp more (sized on 2008, ECB FSR Dec 2008); credit losses take 4.7 pp off the CET1 ratio with the desk off, as the EBA 2023 stress test\'s adverse scenario (−4.6 pp)')}
      {pick('Covid', p.covid_scale > 0 ? 'hist' : 'none', [['none', 'None'], ['hist', 'In year 24']], v => apply({ covid_scale: v === 'hist' ? 1 : 0, ...(v === 'hist' ? { shock_scen: 0 } : {}) }), 'The housing netlist\'s Covid shock at the firms')}
      {pick('Income', p.income_hist >= 1.5 ? 'grow' : 'flat', [['flat', 'Constant'], ['grow', 'Grows 1.53% a year']], v => apply({ income_hist: v === 'grow' ? 2 : 0 }))}
      {pick('Subsidy', stepOn || mode === 'steps' ? 'step' : 'none', [['none', 'None'], ['step', 'A step']], v => { setMode(v === 'step' ? 'steps' : 'historical'); apply({ gov_step: v === 'step' ? -6 : 0 }); }   /* -6 in the bank's unit = the old -20 (9 Dec 2026, one unit) */, 'A step in the owner-occupier subsidy, which holds every tax advantage of owning, the mortgage interest deduction too (CPB)')}
      {(stepOn || mode === 'steps') && <>
        <Knob tip label="Subsidy change" hint="In the bank's unit (total assets = 100), a year." value={p.gov_step} k="gov_step" step={0.5} format={x => `${x > 0 ? '+' : ''}${f(x, 1)}`} set={(k, v) => apply({ [k]: v })}/>
        <Knob tip label="From" hint="" value={p.gov_year} k="gov_year" step={0.5} format={x => `year ${(YEAR0 + x).toFixed(1)}`} set={(k, v) => apply({ [k]: v })}/></>}
      {(p.funding_cut > 0 || p.covid_scale > 0) && <Knob tip label="Shock strength" hint="Magnifies the crisis's credit cut and the Covid shock. ×1 = the sourced sizes: the crisis then takes 4.7 pp off the CET1 ratio with the desk off, as the EBA 2023 adverse scenario." value={p.shock_gain} k="shock_gain" step={0.5} format={x => `× ${f(x, 1)}`} set={(k, v) => apply({ [k]: v })}/>}
    </>}
    {/* production in the Firms agent (9 Dec 2026, after Menkveld 2025, §2-3-4): capital from loans and retained profits */}
    {pick('Production', String(Math.round(p.prod_fn)), [['0', 'Fixed'], ['1', 'Solow'], ['2', 'Solow + technology 1.53%/yr'], ['3', 'AK']], v => apply({ prod_fn: Number(v) }),
      'The firms produce with their capital (loans + retained profits, minus 4% depreciation a year). Solow: diminishing returns, y = k^⅓. Solow + technology: also grows 1.53% a year. AK: y = k, no diminishing returns. Production sets the goods supply and the firms\' loan demand; income stays its own path.')}
    {/* 11 Dec 2026 (Jesse: 'the bank should make profit instead of just paying more dividends') */}
    {pick('Dividend', p.payout >= 0 ? 'report' : 'rest', [['rest', 'All start profit (at rest)'], ['report', '10.9% of profit (report)']], v => apply({ payout: v === 'report' ? 0.109 : -1 }),
      'All start profit: the start profit is paid out, so equity is at rest. 10.9% of profit: the payout of a large Dutch bank in H1 2026 (293m of 2,694m); the rest adds to equity, which then grows every year.')}
    {/* 11 Dec 2026: My Bank's funding from other banks fixed (cash balances) or following the funding need */}
    {pick('Funding from other banks', p.w_follow > 0 ? 'follow' : 'fixed', [['fixed', 'Fixed (cash absorbs changes)'], ['follow', 'Follows the funding need']], v => apply({ w_follow: v === 'follow' ? 1 : 0 }),
      'Fixed: when loans shrink more than deposits, the cash buffer grows. Follows: Treasury repays other banks instead (and borrows when loans grow), so cash stays near its start level.')}
    {seg('Competitor bank', p.competitor > 0, v => apply(v ? { competitor: 1, comp_gap_pp: 0, comp_t1_target_pct: 0 } : { competitor: 0 }))}
    {/* switching (8 Dec 2026, Jesse): how readily customers move to the other bank when the rates differ */}
    {p.competitor > 0 && <>
      <Knob tip label="Switching per rate gap" hint="Share of new and resetting loans that moves per 0.1 pp of rate difference (demo value; 10% at the start)." value={p.comp_share_per_pp} k="comp_share_per_pp" step={0.1} format={x => `${f(x * 10, 0)}% per 0.1 pp`} set={(k, v) => apply({ [k]: v })}/>
      <Knob tip label="Loyal customers" hint="Share that stays with its bank whatever the rate difference (FCA: over half of borrowers stay with their lender)." value={p.comp_loyal} k="comp_loyal" step={0.05} format={x => `${f(x * 100, 0)}%`} set={(k, v) => apply({ [k]: v })}/></>}
    {/* securities market (9 Dec 2026, Jesse's MacroNetwork): households split their savings between deposits and securities */}
    {seg('Securities market', p.sec_on > 0, v => apply({ sec_on: v ? 1 : 0 }))}
    {/* 11 Dec 2026 (Jesse: 'too much to choose from'): the securities market as on/off, a crash size and year, and who the
        crash hits. The demo knobs (move into securities, return follows rates, recovery time) keep their defaults. */}
    {p.sec_on > 0 && <>
      {pick('Securities crash', String(p.sec_shock_pct), [['0', 'None'], ['20', '−20%'], ['40', '−40%'], ['60', '−60%'], ['80', '−80%']], v => apply({ sec_shock_pct: Number(v) }),
        'A fall of the securities price in a quarter, back within a few years. Households hold 241.9 bn in securities (DNB, Q3 2026).')}
      {p.sec_shock_pct > 0 && <>
        <Knob tip label="Crash in" hint="" value={p.sec_shock_year} k="sec_shock_year" step={0.5} format={x => `year ${(YEAR0 + x).toFixed(1)}`} set={(k, v) => apply({ [k]: v })}/>
      </>}</>}
    {/* the Government (9 Dec 2026, Jesse): income tax at the income port; the thesis's price controller with the CBS inside it */}
    <div className="scen-row"><span><b>Government</b></span><span/></div>
    <Knob tip label="Income tax change" hint="Change of the income-tax rate at the income port, between the firms and the households (start rate 30%, a demo value to source)." value={p.tax_pp} k="tax_pp" step={0.5} format={x => `${x > 0 ? '+' : ''}${f(x, 1)} pp`} set={(k, v) => apply({ [k]: v })}/>
    {p.tax_pp !== 0 && <Knob tip label="From" hint="" value={p.tax_year} k="tax_year" step={0.5} format={x => `year ${(YEAR0 + x).toFixed(1)}`} set={(k, v) => apply({ [k]: v })}/>}
    <Knob tip label="VAT change" hint="Change of the VAT rate at the consumption port: households pay the same, the firms receive less (start rate 15%, a demo value to source)." value={p.vat_pp} k="vat_pp" step={0.5} format={x => `${x > 0 ? '+' : ''}${f(x, 1)} pp`} set={(k, v) => apply({ [k]: v })}/>
    {p.vat_pp !== 0 && <Knob tip label="From" hint="" value={p.vat_year} k="vat_year" step={0.5} format={x => `year ${(YEAR0 + x).toFixed(1)}`} set={(k, v) => apply({ [k]: v })}/>}
    {seg('Price controller', p.gov_loop > 0, v => apply({ gov_loop: v ? 1 : 0 }))}
    {p.gov_loop > 0 && <>
      {pick('Gains', gainPreset(p), [['hinf', 'H∞ PID (robust)'], ['zn', 'Ziegler–Nichols PID'], ['custom', 'Own gains']], v => { if (v !== 'custom') apply(GAINS[v as 'hinf' | 'zn']); },
        'The thesis\'s two controllers, designed on the housing netlist (not on this bank copy)')}
      <GainSteps p={p} apply={apply}/>
      </>}
    <p className="muted small">Rate shocks (SOT): the selector in the top bar.</p>
    {/* the coupled netlist of this scenario, ready for LTspice (7 Dec 2026) */}
    <button className="ghost small scen-dl" onClick={() => void fetch('api/bank/netlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ overrides: overrides(p), alm_on: alm, housing_feedback: fb }) })
      .then(r => r.blob()).then(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'alm_model.net'; a.click(); URL.revokeObjectURL(a.href); })}>Download netlist (LTspice)</button>
  </div>;

  // Full-window layout (Jesse, 25 Nov 2026): the canvas always fills the window, no page scroll. Controls in the top bar
  // (portal into the app header), results and notes in a collapsible panel on the right.
  const top = slot && createPortal(<>
    {/* the control-loop view is hidden (Jesse, 26 Nov 2026: the bus view is the one to use); ?view=loop still opens it */}
    {loopUrl && <div className="seg bank-view-switch" role="tablist" aria-label="View">
      <button role="tab" aria-selected={view === 'bus'} className={view === 'bus' ? 'on' : ''} onClick={() => setView('bus')}>Network view</button>
      <button role="tab" aria-selected={view === 'loop'} className={view === 'loop' ? 'on' : ''} onClick={() => setView('loop')}>Control-loop view</button>
    </div>}
    {view === 'bus' && <div ref={setBusSlot} className="bus-tools-slot"/>}
    {busy && <LoaderCircle className="spin" size={16} aria-label="Running"/>}
  </>, slot);
  return <div className="bank-mode full">
    {top}
    {/* docks as in the Government controls tab: a handle on each side, a dock with a collapse button when open */}
    {view === 'bus' && (scen ? <aside className="inspector left-dock bank-scen" aria-label="Scenario"><button className="dock-toggle" aria-label="Collapse scenario panel" title="Collapse" onClick={() => setScen(false)}><Minus size={14}/></button>{left}</aside>
      : <button className="dock-handle bank-handle" aria-label="Open scenario panel" title="Open scenario panel" onClick={() => setScen(true)}><ChevronRight size={16}/><span>Scenario</span></button>)}
    <div className="bank-main">
    {lab && <SotLab onClose={() => setLab(false)} onCanvas={toCanvas}/>}
    {plab && <PortfolioLab onClose={() => setPlab(false)}/>}
    {llab && <LiquidityLab onClose={() => setLlab(false)}/>}
    {welcome && <div className="backdrop" role="dialog" aria-modal="true" aria-label="Welcome"><div className="modal bank-welcome">
      <p className="eyebrow">ALM Lab</p><h2>Two banks and the housing market, as one circuit</h2>
      <p>See how a bank’s ALM desk steers its rates to keep its capital and funding on target, what its ALCO can choose, and what happens when a competitor moves or a regulatory rate shock hits.</p>
      <div className="welcome-actions"><button className="primary" onClick={() => { setWelcome(false); setStory(1); }}>Start the guided tour</button>
        <button className="ghost" onClick={() => setWelcome(false)}>Explore on my own</button></div></div></div>}
    {error && <p className="notice bad">{error}</p>}
    {broken.length > 0 && <p className="notice bad">{broken.map(r => `${r === now ? 'This run' : 'The comparison'} runs away in year ${((r.breakdown_year ?? 0) + YEAR0).toFixed(1)}`).join('; ')}: the desk raises rates, prices fall, Tier 1 falls further, the desk raises rates again. The model leaves its valid range there, so the lines stop.</p>}

    {view === 'bus' && (now?.result ? <AltCtx.Provider value={lawCmp && alt?.result ? { result: alt.result, names: p.desk_nii > 0 ? ['NII desk', 'Tier 1 & NSFR desk'] : ['Tier 1 & NSFR desk', 'NII desk'] } : null}><BankBusView result={now.result} patch={patchMap} desk={<LiveDesk p={p} alm={alm}/>} toolsSlot={busSlot}
      crisisOn={p.funding_cut > 0 || p.premium_pp > 0} shock={p.shock_scen} setShock={k => set('shock_scen', k)} alm={alm} setAlm={setAlm} story={story} setStory={setStory} caption={labCap} cinfo={{ desk: p.comp_desk > 0, target: p.comp_t1_target_pct, Kp: p.Kp_c, Ki: p.Ki_c, gap: p.competitor > 0 ? p.comp_gap_pp : 0, rmStep: p.comp_rm_pp, rsStep: p.comp_rs_pp, stepYear: p.step_year }} ctl={ctl} busy={busy} onPortfolio={onPortfolio} onAction={id => { if (id === 'sotlab') { setPlab(false); setLab(true); } if (id === 'portlab') { setLab(false); setPlab(true); } }}/></AltCtx.Provider> : <section className="panel"><p className="muted">{busy || !error ? 'Running the bank netlist…' : 'No run.'}</p></section>)}
    {view === 'loop' && <BankCtx.Provider value={variant}>
      {scenario && now?.result ? <ModelMap key="bank" scenario={scenario} result={now.result} pinned={null} busy={busy} run={() => {}} setFeedback={setAlm} update={() => {}} design={DESIGN} setDesign={() => {}} lag={0} left={left}/>
        : <section className="panel"><p className="muted">{busy || !error ? 'Running the bank netlist…' : 'No run.'}</p></section>}
    </BankCtx.Provider>}

    </div>
    {side ? <aside className="inspector bank-side" aria-label="Results"><button className="dock-toggle" aria-label="Collapse panel" title="Collapse panel" onClick={() => setSide(false)}><Minus size={14}/></button>
    {/* the labs (9 Dec 2026, Jesse: out of the top bar, into the panel) */}
    <section className="panel"><p className="eyebrow">Labs</p><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <button className={lab ? 'primary small lab-open' : 'secondary small lab-open'} aria-pressed={lab} onClick={() => { setPlab(false); setLlab(false); setLab(v => !v); }}>SOT lab</button>
      <button className={plab ? 'primary small lab-open' : 'secondary small lab-open'} aria-pressed={plab} onClick={() => { setLab(false); setLlab(false); setPlab(v => !v); }}>Portfolio lab</button>
      <button className={llab ? 'primary small lab-open' : 'secondary small lab-open'} aria-pressed={llab} onClick={() => { setLab(false); setPlab(false); setLlab(v => !v); }}>Liquidity lab</button>
    </div></section>
    {pfVal != null && <section className="panel port-panel"><p className="eyebrow">Treasury · Mortgage portfolio {cbusy && <LoaderCircle className="spin" size={13} aria-label="Valuing"/>}</p>
      <h3>Valued with the housing market · {(YEAR0 + pfVal).toFixed(1)}</h3>
      <p className="muted small">Today’s book (at the canvas cursor) runs off along the model’s own future: the canvas scenario, including the ALCO’s choices, with a parallel rate move of −2 … +2 pp added at the cursor. Route 1: the simulated moves. Route 2: the small-signal transfer function at s = r. About 7 s per half year of cursor; demo prepayment values.</p>
      {cerr && <p className="notice bad">{cerr}</p>}
      {cp ? <>{cp.beyond_run_years > 0 && <p className="muted small">The run ends in year {(YEAR0 + 29).toFixed(0)}: the last {cp.beyond_run_years.toFixed(1)} years of the run-off hold the rates and moving rate of that year.</p>}
        <CoupledView cp={cp} loop={alm ? 'closed' : 'open'}/></> : <p className="muted">{cbusy ? 'Valuing (about 7 seconds)…' : ''}</p>}
    </section>}
    {ceoBase && now && <section className="panel ceo-effect"><p className="eyebrow">Effect of the ALCO’s choices</p>
      <p className="muted small">The run with the ALCO’s choices minus the same run without them; year 0 is the decision year ({(YEAR0 + p.step_year).toFixed(1)}).</p>
      <ResponseView main={{ base: ceoBase as unknown as Run, step: now as unknown as Run }} compIn={p.competitor > 0} t0={p.step_year} compact/></section>}
    {sentence && <p className="bank-sentence">{sentence}</p>}
      {charts && now && <section className="panel">
      <Key_ items={legend}/>
      <div className="bank-grid3">
        <BankChart title="House price index (100 = start)" unit="index" lines={charts.price} crisis={charts.crisis}/>
        <BankChart title="Underwater share" unit="% of owners" lines={charts.uw} crisis={charts.crisis}/>
        <div><BankChart title="Client rates: mortgage and savings rate, and FTP" unit="% a year" lines={charts.rates} crisis={charts.crisis}/><Key_ items={[{ name: 'Mortgage rate', color: C.mortgage }, { name: 'Savings rate', color: C.savings }, { name: 'FTP', color: C.ftp }]}/></div>
        <div><BankChart title="Solvency risk: Tier 1 capital ratio" unit="%" lines={charts.t1} crisis={charts.crisis}/><Key_ items={[{ name: 'target', color: C.target, dash: 'dash' }]}/></div>
        <div><BankChart title="Liquidity risk: NSFR" unit="%" lines={charts.ltf} crisis={charts.crisis}/><Key_ items={[{ name: 'target', color: C.target, dash: 'dash' }]}/></div>
        <div><BankChart title="Disturbances" unit="% of default size" lines={charts.dist} crisis={charts.crisis}/><Key_ items={[{ name: 'Deposits of other banks withdrawn (% of their deposits)', color: C.shock }, { name: 'Covid shock (% of its main-model size)', color: C.covid }, { name: 'Subsidy path (% of its start level)', color: C.savings }]}/></div>
      </div>
      </section>}
    <details className="panel more bank-how"><summary>How it works</summary>
      <ul>
        <li><b>Engine:</b> a separate copy of the housing netlist with the bank added, run in ngspice. The housing model on the rest of the site is unchanged.</li>
        <li><b>Mortgage book:</b> dM/dt = θ·V·ℓ<sub>new</sub> − θ·M − M/T. V follows the house price, θ (movers) is lower when underwater, ℓ<sub>new</sub> is the smaller of the LTV limit and the LTI room. It replaces the netlist's outside mortgage input; the netlist's own debt integrator holds M.</li>
        <li><b>Client rates:</b> mortgage rate = FTP + spread/2, savings rate = FTP − spread/2. The mortgage rate drives the netlist's mortgage interest (debt × rate), multiplied by the rate-channel strength. The savings rate drives the netlist's savings interest.</li>
        <li><b>Bank:</b> deposits follow the savings rate; equity grows with net interest income minus losses on underwater mortgages; Tier 1 = equity / risk-weighted assets.</li>
        <li><b>Loans:</b> a short book (1.3 years) fed by the netlist's loan port; firms borrow less when the loan rate rises, the firm-loan interest floats with it, and in the crisis part of the firm-credit cut reaches the bank and some firm loans default.</li>
        <li><b>ALM Desk:</b> PI on the FTP rate for the NSFR (liquidity risk: long mortgages need more stable funding than short loans), PI on the spread for the Tier 1 capital ratio (solvency risk).</li>
        <li><b>Disturbances:</b> other banks withdraw part of their deposits and raise the premium (W-shaped, as the housing model's financial crisis); your bank lends less to firms and households when it loses funding (credit supply, Khwaja & Mian 2008; tighter credit lowers house prices as in DNB 2015); the Covid shock at the firms; the government's historical subsidy path and an optional step.</li>
      </ul>
      <p className="muted note">The bank lends long mortgages as well as short loans to firms; the liquidity target is the NSFR; the crisis enters as a withdrawal of other banks' deposits. Checked against the Netherlands 2008–2014: the desk raises the mortgage rate (Dutch rates stayed about 1 pp above neighbouring countries), protects capital, and house prices fall. The bank channel alone gives about −7%; the −21% fall of 2008–2013 also had other causes. NSFR factors from Basel III: the deposits of other banks are short-term interbank funding and count 0%. Any funding gap is borrowed from the central bank at the crisis premium plus a 2 pp penalty; "Rates frozen" means the bank keeps its rates and absorbs that cost. The gains and the rate-channel strength are demo choices, not estimates.</p>
    </details>
    </aside>
      : <button className="dock-handle bank-handle" aria-label="Open panel" title="Open panel" onClick={() => setSide(true)}><ChevronLeft size={16}/><span>Panel</span></button>}
  </div>;
}
