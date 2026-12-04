// Portfolio lab (30 Nov 2026, after the ALM department's note on prepayment): My Bank's mortgage portfolio as vintages
// with a 10-year fixed rate, prepayment (penalty-free allowance, movers who do not port, refinancing when rates fall),
// and the economic value of the book. EV(s) = ∫ CF(t) e^(−st) dt is the Laplace transform of the book's cash flows at
// s = the rate; duration = −EV′/EV and convexity = EV″/EV are its first two moments. Two runs with the same rate move:
// with the refinancing option (green) and without it (grey), so the option's effect is the gap between them.
// Prepayment values are demo choices (Claude), not sourced.
import { useEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { api } from './api';
import { Chart, type Line } from './Chart';

type Series = (number | null)[];
interface Portfolio { t_years: number[]; shifts: number[]; ev: (number[] | null)[]; ev_fixed: (number[] | null)[]; balance: (number[] | null)[]; coupon_pct: (number[] | null)[]; tau: number[] }
interface Run { ok: boolean; breakdown_year: number | null; t_years: number[]; ledger: { values: Record<string, Series> }; portfolio: Portfolio }
export type Loop = 'open' | 'closed';
type DC = { ev: number; duration: number; convexity: number };
export interface Coupled { shifts: number[]; val_year: number; beyond_run_years: number; r0_pct: number; theta0_pct: number; balance: number; ev: Record<string, number[]>;
  route1: Record<string, DC>; route2: Record<string, DC & { macaulay: number; macaulay_c: number; Y0: number; Y1: number }>;
  step_response: { t: number[]; cf: number[]; cf_rates_only: number[]; resets: number[]; lumps_per_pp: number[] }; freq: { cycle_years: number[]; gain: number[] };
  paths: { t: number[]; theta_pct: Record<string, number[]>; rnew_pct: Record<string, number[]> } }

const MOVE_YEAR = 3;   // run year of the rate move (1999.5), as the SOT lab
const MOVES: [number, string, string][] = [[2, 'Rates −2 pp', 'the whole curve 200 bp down (SOT parallel down)'], [1, 'Rates +2 pp', 'the whole curve 200 bp up (SOT parallel up)'], [0, 'No move', 'rates stay where they are']];
const G = '#2e8b57', GR = '#8c8c8c', BLUE = '#2b6cb0', AMBER = '#b9770e';

function overrides(move: number, beta: number, port: number, fixed: boolean) {
  return { covid_scale: 0, funding_cut: 0, premium_pp: 0, income_hist: 0, hist_subsidy: 0, shock_year: MOVE_YEAR, shock_scen: move,
    pre_beta: beta, pre_port: port, fixed_book: fixed ? 1 : 0 } as Record<string, number>;
}

function useRuns(move: number, beta: number, port: number, fixed: boolean, loop: Loop) {
  const [res, setRes] = useState<{ opt: Run; none: Run } | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    const t = window.setTimeout(() => {
      setBusy(true);
      const alm_on = loop === 'closed';
      Promise.all([api<Run>('/bank/simulate', { overrides: overrides(move, beta, port, fixed), alm_on, housing_feedback: true }),
        api<Run>('/bank/simulate', { overrides: overrides(move, 0, port, fixed), alm_on, housing_feedback: true })])
        .then(([opt, none]) => { if (mine === turn.current) { setRes({ opt, none }); setErr(''); } })
        .catch(e => { if (mine === turn.current) setErr((e as Error).message); })
        .finally(() => { if (mine === turn.current) setBusy(false); });
    }, 250);
    return () => clearTimeout(t);
  }, [move, beta, port, fixed, loop]);
  return { res, busy, err };
}

// Coupled valuation (1 Dec 2026): the future paths from the netlist with the housing market and the desk, not frozen.
// About 7 s per valuation date (9 runs), cached on the server; the date is rounded to half a year.
export function useCoupled(body: { overrides: Record<string, number>; alm_on: boolean; housing_feedback: boolean; val_year: number } | null) {
  const [res, setRes] = useState<Coupled | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const turn = useRef(0), key = body ? JSON.stringify(body) : '';
  useEffect(() => {
    const mine = ++turn.current;
    if (!body) return;
    const t = window.setTimeout(() => {
      setBusy(true);
      api<Coupled>('/bank/portfolio_coupled', body)
        .then(r => { if (mine === turn.current) { setRes(r); setErr(''); } })
        .catch(e => { if (mine === turn.current) setErr((e as Error).message); })
        .finally(() => { if (mine === turn.current) setBusy(false); });
    }, 700);
    return () => clearTimeout(t);
  }, [key]);  // eslint-disable-line react-hooks/exhaustive-deps
  return { cp: res, cbusy: busy, cerr: err };
}

const f = (v: number | null | undefined, d = 2) => v == null || !isFinite(v) ? '–' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(d);

/** the vintages at one moment: bar height = the vintage's balance (model units, the whole book starts at 100), number in the
 * bar; label on top = its fixed coupon. Green: coupon above today's new-loan rate (by more than 0.05 pp), so worth more than
 * par and the loans customers want to refinance; grey: coupon at or below today's rate.
 * Since 2 Dec 2026 all bars are green (Jesse): the colour added little; today's rate is in the legend. */
// y-axis and a fixed scale (4 Dec 2026, Jesse: 'the bars move up and down without knowing what happens'): ymax is the
// largest balance over the run when given, so a bar's height means the same at every cursor position
export function Vintages({ B, c, tau, rnew, ymax }: { B: number[]; c: number[]; tau: number[]; rnew: number; ymax?: number }) {
  const W = 420, H = 206, l = 44, b = 34, t = 24, bw = (W - l - 8) / B.length, top = Math.max(ymax ?? 0, ...B, 1e-9), ph = H - t - b - 12;
  const step = (() => { const r = top / 4, p = 10 ** Math.floor(Math.log10(r)), m = r / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; })();
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, k) => k * step), yOf = (v: number) => H - b - v / top * ph;
  return <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Vintages of the mortgage book: balance and coupon by years to the rate reset">
    {ticks.map(v => <g key={v}><line x1={l - 3} x2={W - 4} y1={yOf(v)} y2={yOf(v)} stroke="#e4e9ef" strokeWidth={1}/>
      <text x={l - 6} y={yOf(v) + 3} textAnchor="end" className="mini-tick">{v < 10 && step < 1 ? v.toFixed(1) : v.toFixed(0)}</text></g>)}
    <line x1={l - 3} x2={l - 3} y1={yOf(top)} y2={H - b} stroke="#9aa6b2" strokeWidth={1}/>
    <text x={10} y={t + ph / 2} className="mini-tick" transform={`rotate(-90 10 ${t + ph / 2})`} textAnchor="middle">balance (model units)</text>
    {B.map((x, i) => { const h = x / top * ph, X = l + i * bw + 3;
      return <g key={i}><rect x={X} y={H - b - h} width={bw - 6} height={Math.max(h, 0.5)} rx={3} fill={G} opacity={0.85}><title>{`${tau[i].toFixed(1)} years to reset: balance ${x.toFixed(1)}, coupon ${c[i].toFixed(2)}%`}</title></rect>
        <text x={X + (bw - 6) / 2} y={H - b - h - 3} textAnchor="middle" className="mini-tick">{c[i].toFixed(2)}%</text>
        <text x={X + (bw - 6) / 2} y={H - b + 13} textAnchor="middle" className="mini-tick">{tau[i].toFixed(1)}</text></g>; })}
    <text x={l} y={H - 4} className="mini-tick">years to the rate reset →</text>
    <text x={4} y={11} className="mini-tick">on top = fixed coupon · new loans today at {rnew.toFixed(2)}%</text>
  </svg>;
}

/** The coupled valuation (1 Dec 2026): snapshot against coupled (route 1) and small signal (route 2), with the paths, the
 * step response and the frequency response. Used in the Portfolio lab and in the canvas's side panel (Mortgage portfolio). */
export function CoupledView({ cp, loop }: { cp: Coupled; loop: Loop }) {
  const cv = useMemo(() => {
    const x = cp.shifts, P = cp.paths, sr = cp.step_response;
    const three = (k: 'theta_pct' | 'rnew_pct'): Line[] => [['-1.0', '−1 pp', G, undefined], ['0.0', 'no further move', GR, 'dash'], ['1.0', '+1 pp', BLUE, undefined]]
      .map(([d, n, c, dash]) => ({ name: n as string, x: P.t, y: P[k][d as string], color: c as string, dash: dash as string | undefined, width: 2.2 }));
    return {
      // EV minus its own tangent at 0 (slope = −duration × EV): what is left is the curvature, ½·C·EV·d² for small d
      curve: ([['snapshot', 'snapshot (today frozen)', GR, 'dash', cp.route1.snapshot], ['coupled', 'coupled, simulated (route 1)', G, undefined, cp.route1.coupled],
        ['linear', 'small signal, to 2nd order (route 2)', BLUE, 'dot', cp.route2.coupled]] as [string, string, string, string | undefined, DC][])
        .map(([k, n, c, dash, r]) => ({ name: n, x, y: cp.ev[k].map((v, i) => +(v - r.ev * (1 - r.duration * x[i] / 100)).toFixed(3)), color: c, dash, width: k === 'coupled' ? 2.6 : 2 })),
      rnew: three('rnew_pct'), theta: three('theta_pct'),
      step: [{ name: 'repaid at par at the resets', x: sr.resets, y: sr.lumps_per_pp, color: AMBER, bar: true },
        { name: 'housing + desk + prepayment', x: sr.t, y: sr.cf, color: G, width: 2.4 },
        { name: 'rate path only (housing frozen)', x: sr.t, y: sr.cf_rates_only, color: BLUE, dash: 'dash', width: 2 }] as Line[],
      freq: [{ name: '|G(jω)|: cash flow per pp of rate', x: cp.freq.cycle_years, y: cp.freq.gain, color: G, width: 2.4 }] as Line[],
    };
  }, [cp]);
  const card = (title: string, how: string, lines: Line[] | undefined, unit: string) => lines && <div className="lab-card"><Chart title={title} unit={unit} lines={lines} height={200}/><p className="muted small">{how}</p></div>;
  return <>
            <ul className="lab-story"><li><b>Valued in {(1996.46 + cp.val_year).toFixed(1)}</b> (new loans at {f(cp.r0_pct, 2)}%, moving rate {f(cp.theta0_pct, 2)}% a year): convexity <b>{f(cp.route1.coupled.convexity, 1)}</b> years² coupled against {f(cp.route1.snapshot.convexity, 1)} in the snapshot; duration {f(cp.route1.coupled.duration, 2)} against {f(cp.route1.snapshot.duration, 2)} years.</li></ul>
            <div className="lab-grid">
              <div className="lab-card"><Chart title="Curvature: economic value minus its tangent" unit="model units" lines={cv.curve} height={270} xaxis={{ title: 'parallel move (pp)', dtick: 1, fmt: '+.0f' }}/>
                <p className="muted small">EV(s) at s = today’s rate + the move, minus the straight line of its duration. Bending down = negative convexity. Green: the cash flows of the simulated run after each move. Dotted: route 2’s quadratic.</p></div>
              <div className="lab-card"><table className="lab-table"><caption>Duration (years) and convexity (years²)</caption>
                <thead><tr><th></th><th>Duration</th><th>Convexity</th><th>Convexity, no refinancing</th></tr></thead>
                <tbody>
                  <tr><td>Snapshot (today frozen)</td><td>{f(cp.route1.snapshot.duration, 2)}</td><td>{f(cp.route1.snapshot.convexity, 1)}</td><td>{f(cp.route1.snapshot_fixed.convexity, 1)}</td></tr>
                  <tr><td>Rate path only (housing frozen)</td><td>{f(cp.route1.rates_only.duration, 2)}</td><td>{f(cp.route1.rates_only.convexity, 1)}</td><td>{f(cp.route1.rates_only_fixed.convexity, 1)}</td></tr>
                  <tr><td><b>Coupled, simulated</b> (route 1)</td><td><b>{f(cp.route1.coupled.duration, 2)}</b></td><td><b>{f(cp.route1.coupled.convexity, 1)}</b></td><td>{f(cp.route1.coupled_fixed.convexity, 1)}</td></tr>
                  <tr><td>Small signal (route 2)</td><td>{f(cp.route2.coupled.duration, 2)}</td><td>{f(cp.route2.coupled.convexity, 1)}</td><td>{f(cp.route2.coupled_fixed.convexity, 1)}</td></tr>
                </tbody></table>
                <p className="muted small">Route 1: differences of EV at ±0.1 pp. Route 2: D = (m₁ − Y₀)/m₀, C = (m₂ − 2Y₁)/m₀, with m<sub>j</sub> the moments of today’s cash flows and Y<sub>j</sub> those of their step response, all at s = r. Static (Macaulay) part: D {f(cp.route2.coupled.macaulay, 2)}, C {f(cp.route2.coupled.macaulay_c, 1)}. Route 2 is linear in the move, so it misses most of the option’s curvature; route 1 has it in full.</p></div>
              {card('Rate for new mortgages after the move', 'What the snapshot freezes. ' + (loop === 'closed' ? 'Closed loop: the desk pulls the rate back over the years, so the refinancing incentive fades.' : 'Open loop: the rate stays moved.'), cv.rnew, '%')}
              {card('Moving rate after the move (housing model)', 'Higher rates: lower house prices, more homes under water, fewer movers and fewer prepayments. Lower rates: the reverse.', cv.theta, '% a year')}
              {card('Step response: cash flow per +1 pp', 'The change in today’s book’s cash flow after a +1 pp step, from the linearised model (route 2). Its Laplace transform Y(s) at s = r gives the duration and convexity terms. Bars: the change in what is repaid at par at each reset.', cv.step, 'units / year')}
              <div className="lab-card"><Chart title="Frequency response: rate cycle to cash flow" unit="units / year per pp" lines={cv.freq} height={200} xaxis={{ title: 'length of the rate cycle (years)', dtick: 1, fmt: '', log: true, tickvals: [2, 5, 10, 20, 40] }}/>
                <p className="muted small">G(s) = s·Y(s) on s = jω: how much the book’s cash flow moves when the rate goes up and down in a cycle of this length. Cycles shorter than 1.5 years are left out: they hit the yearly reset grid of the 10 vintages (a model artefact).</p></div>
            </div>
</>;
}

export function PortfolioLab({ onClose }: { onClose: () => void }) {
  const [move, setMove] = useState(2), [loop, setLoop] = useState<Loop>('open'), [beta, setBeta] = useState(1.5), [port, setPort] = useState(0.5), [fixed, setFixed] = useState(true);
  const [after, setAfter] = useState(1);   // years after the move for the value curve and the vintages
  const { res, busy, err } = useRuns(move, beta, port, fixed, loop);
  const val = Math.min(Math.max(Math.round((MOVE_YEAR + after) * 2) / 2, 1), 19);
  const { cp, cbusy, cerr } = useCoupled({ overrides: overrides(move, beta, port, fixed), alm_on: loop === 'closed', housing_feedback: true, val_year: val });

  const view = useMemo(() => {
    if (!res) return null;
    const { opt, none } = res, x = opt.t_years.map(t => +(t - MOVE_YEAR).toFixed(2));
    const V = (r: Run, k: string) => (r.ledger.values[k] ?? []) as number[];
    const two = (k: string, scale = 1): Line[] => [
      { name: 'without refinancing option', x, y: V(none, k).map(v => v == null ? v : v * scale), color: GR, dash: 'dash', width: 2 },
      { name: 'with refinancing option', x, y: V(opt, k).map(v => v == null ? v : v * scale), color: G, width: 2.4 }];
    const P = opt.portfolio, Pn = none.portfolio;
    const near = (yrs: number[], want: number) => yrs.reduce((bi, t, i) => Math.abs(t - want) < Math.abs(yrs[bi] - want) ? i : bi, 0);
    const ip = near(P.t_years, MOVE_YEAR + after), ig = near(opt.t_years, MOVE_YEAR + after);
    const ev = P.ev[ip], evf = P.ev_fixed[ip], B = P.balance[ip], c = P.coupon_pct[ip];
    const at = (k: string, r = opt) => V(r, k)[ig];
    const ev0 = ev ? ev[P.shifts.indexOf(0)] : null, dur = at('duration');
    const curve: Line[] = ev && evf && ev0 != null ? [
      { name: 'without refinancing option', x: P.shifts, y: evf, color: GR, dash: 'dash', width: 2 },
      { name: 'with refinancing option', x: P.shifts, y: ev, color: G, width: 2.6 },
      // the tangent at today's rate: slope −duration × EV (the first moment); the curve bends away from it by the convexity
      { name: 'tangent (duration)', x: [-1.5, 1.5], y: [-1.5, 1.5].map(d => ev0 * (1 - dur * d / 100)), color: BLUE, dash: 'dot', width: 1.5 }] : [];
    return {
      x, curve, B, c, tau: P.tau, rnew: at('new_rate'), ev0, gain: at('ev_gain'), dur, cvx: at('convexity'), cvxf: at('convexity_fixed'),
      evNone: Pn.ev[ip]?.[P.shifts.indexOf(0)] ?? null,
      prepay: two('prepay_refi'), move: [{ name: 'movers who do not port', x, y: V(opt, 'prepay_move'), color: AMBER, width: 2.2 }] as Line[],
      rates: [{ name: 'average coupon of the book', x, y: V(opt, 'coupon'), color: G, width: 2.4 }, { name: 'rate for new mortgages', x, y: V(opt, 'new_rate'), color: BLUE, width: 2 },
        { name: 'coupon, no refinancing option', x, y: V(none, 'coupon'), color: GR, dash: 'dash', width: 2 }] as Line[],
      carry: [{ name: 'with − without refinancing option', x, y: V(opt, 'nii').map((v, i) => v == null || V(none, 'nii')[i] == null ? null : v - V(none, 'nii')[i]) as number[], color: G, width: 2.4 }] as Line[], nii: two('nii'), cvxT: two('convexity'), gainT: two('ev_gain'),
      ok: opt.ok && none.ok,
    };
  }, [res, after]);

  const card = (title: string, how: string, lines: Line[] | undefined, unit: string) => lines && <div className="lab-card"><Chart title={title} unit={unit} lines={lines} height={200}/><p className="muted small">{how}</p></div>;
  return <div className="rate-lab" role="dialog" aria-label="Portfolio lab">
    <header className="lab-head"><div><p className="eyebrow">Mortgage portfolio · prepayment and economic value</p><h2>Portfolio lab</h2></div>
      {busy && <LoaderCircle className="spin" size={18} aria-label="Running"/>}
      <button className="ghost" onClick={onClose} aria-label="Close Portfolio lab"><X size={16}/> Close</button></header>
    <div className="lab-body">
      <aside className="lab-controls">
        <p className="muted small">My Bank’s mortgages as <b>10 vintages</b> with a 10-year fixed rate: each keeps its coupon until its reset. Customers repay early through the penalty-free allowance, when they move without taking the loan along, and when today’s rate is clearly below their coupon (refinancing). Green: with that refinancing option. Grey dashed: the same run without it.</p>
        <h4>1 · Rate move in {(1996.46 + MOVE_YEAR).toFixed(1)}</h4>
        <div className="lab-presets">{MOVES.map(([k, n, how]) => <button key={k} className={'ghost small' + (move === k ? ' on' : '')} aria-pressed={move === k} onClick={() => setMove(k)}><b>{n}</b>&nbsp;· {how}</button>)}</div>
        <h4>2 · Customers</h4>
        <label className="lab-slider">Movers who take their loan along: <b>{Math.round(port * 100)}%</b>
          <input type="range" min={0} max={1} step={0.05} value={port} aria-label="Share of movers who port the loan" onChange={e => setPort(+e.target.value)}/></label>
        <label className="lab-slider">Refinancing sensitivity: <b>{beta.toFixed(1)}</b> <small>(prepaid share a year per unit of rate gap)</small>
          <input type="range" min={0} max={5} step={0.1} value={beta} aria-label="Refinancing sensitivity" onChange={e => setBeta(+e.target.value)}/></label>
        <h4>3 · Bank</h4>
        <div className="lab-row"><span>My ALM desk</span><div className="segmented small" role="group" aria-label="My ALM desk">{(['open', 'closed'] as Loop[]).map(l => <button key={l} className={loop === l ? 'active' : ''} aria-pressed={loop === l} onClick={() => setLoop(l)}>{l === 'open' ? 'Open loop' : 'Closed loop'}</button>)}</div></div>
        <label className="check bk-toggle"><input type="checkbox" checked={fixed} onChange={e => setFixed(e.target.checked)}/> Income at each vintage’s fixed coupon</label>
        <p className="muted small">Off: the whole book earns today’s rate at once, as in the model before.</p>
        <h4>4 · Look at the book</h4>
        <label className="lab-slider"><b>{after.toFixed(1)}</b> years after the move
          <input type="range" min={-1} max={12} step={0.3} value={after} aria-label="Years after the rate move" onChange={e => setAfter(+e.target.value)}/></label>
        <details className="lab-notes"><summary>Economic value as a Laplace transform</summary><ul className="muted small">
          <li>Present value = <b>EV(s) = ∫ CF(t)·e<sup>−st</sup> dt</b> at s = the rate: the Laplace transform of the book’s cash flows.</li>
          <li>Each vintage pays (coupon + k)·B·e<sup>−kt</sup> until its reset, then the rest at par: EV<sub>i</sub>(s) = B<sub>i</sub>[(c<sub>i</sub>+k<sub>i</sub>)/(s+k<sub>i</sub>)·(1−e<sup>−(s+k<sub>i</sub>)τ<sub>i</sub></sup>) + e<sup>−(s+k<sub>i</sub>)τ<sub>i</sub></sup>], one pole at −k<sub>i</sub> (repayment + prepayment).</li>
          <li><b>Duration</b> = −EV′/EV, the first moment of the discounted cash flows; <b>convexity</b> = EV″/EV, the second.</li>
          <li>With refinancing, k<sub>i</sub> grows when rates fall: the pole moves left and the value is pulled back towards par exactly when the high coupons are worth most. That is <b>negative convexity</b>.</li>
          <li><b>Valued with the housing market</b> (lower section): the same transform, but the cash flows come from the coupled model after the move instead of today’s frozen rates. Route 2 linearises the model: the cash-flow step response y(t) has Laplace transform Y(s) = G(s)/s, and D = (m₁ − Y(r))/m₀, C = (m₂ + 2Y′(r))/m₀.</li>
          <li>Flat curve, continuous compounding, discounted at the rate for new mortgages; a parallel move shifts the discount rate and the refinancing incentive together.</li>
        </ul></details>
        <details className="lab-notes"><summary>Demo values (not sourced)</summary><ul className="muted small">
          <li>Penalty-free allowance used: 2% a year (the allowance itself is 10–20% of the loan a year).</li>
          <li>Movers: the housing model’s moving rate (6% a year, lower when homes are under water); 50% take the loan along.</li>
          <li>Refinancing: 1.5 × (coupon − today’s rate − 0.5 pp), smoothed; prepaid money is lent again at today’s rate.</li>
          <li>No prepayment penalty income yet; the competitor’s book still earns today’s rate.</li>
        </ul></details>
      </aside>
      <section className="lab-results">
        {err && <p className="notice bad">{err}</p>}
        {view && !view.ok && <p className="notice bad">A run breaks down: the model leaves its valid range.</p>}
        {view ? <>
          <ul className="lab-story"><li><b>{after.toFixed(1)} years after the move:</b> the book is worth {f(view.ev0, 1)} against a balance of {f(view.ev0 != null && view.gain != null ? view.ev0 - view.gain : null, 1)} ({view.gain != null && view.gain >= 0 ? '+' : ''}{f(view.gain, 2)}); duration {f(view.dur, 2)} years; convexity {f(view.cvx, 1)} years² with the refinancing option, {f(view.cvxf, 1)} without it.</li></ul>
          <div className="lab-grid">
            <div className="lab-card"><Chart title={`Economic value of the book against a further rate move · ${after.toFixed(1)} yr after`} unit="model units" lines={view.curve} height={270} xaxis={{ title: 'further parallel move (pp)', dtick: 1, fmt: '+.0f' }}/>
              <p className="muted small">EV(s) at s = today’s rate + the move. Green bends below the grey on the left: falling rates trigger refinancing, so the value cannot rise as much (negative convexity). Dotted: the tangent, whose slope is the duration.</p></div>
            <div className="lab-card"><figure className="chart"><figcaption>The vintages · new loans at {f(view.rnew, 2)}%</figcaption>{view.B && view.c && <Vintages B={view.B} c={view.c} tau={view.tau} rnew={view.rnew ?? 0}/>}</figure>
              <p className="muted small">Balance per vintage by years to its rate reset, fixed coupon on top. At the reset a vintage is fixed again at that day’s rate and starts at the left.</p></div>
            {card('Effective convexity (years²)', 'Negative while rates sit below the coupons: the bank is short the customers’ option.', view.cvxT, 'years²')}
            {card('Economic value − book', 'What the fixed coupons are worth above par. Refinancing takes it away faster.', view.gainT, 'units')}
            {card('Prepayments: refinancing (a year)', 'Loans repaid early to refinance at today’s rate.', view.prepay, 'units / year')}
            {card('Prepayments: movers who do not port (a year)', 'The link with the housing market: the moving rate comes from the housing model.', view.move, 'units / year')}
            {card('Coupon of the book against the rate for new loans', 'The book reprices one vintage at a time; refinancing makes it reprice faster.', view.rates, '%')}
            {card('Net interest income lost through refinancing (a year)', 'The run with the option minus the run without it. Each refinanced loan earns (old coupon − today’s rate) less from then on: €100m at 4% lent again at 2.5% loses €1.5m a year.', view.carry, 'units / year')}
            {card('My net interest income (a year)', 'All of My Bank’s interest income minus expense.', view.nii, 'units / year')}
          </div>
          <h3 className="lab-sub">Valued with the housing market {cbusy && <LoaderCircle className="spin" size={14} aria-label="Valuing"/>}</h3>
          <p className="muted small">The value above is a snapshot: today’s moving rate and new-loan rate are frozen for the rest of each loan’s life. Here the future comes from the model itself: the rate move enters the netlist, the housing market and {loop === 'closed' ? 'the ALM desk respond' : 'the housing market responds (desk off)'}, and today’s book runs off along those simulated paths. Two routes: <b>simulated</b> moves of −2 … +2 pp (route 1), and the <b>small-signal transfer function</b> of the linearised model at s = r (route 2).</p>
          {cerr && <p className="notice bad">{cerr}</p>}
          {cp ? <CoupledView cp={cp} loop={loop}/> : <p className="muted">{cbusy ? 'Valuing (about 7 seconds)…' : ''}</p>}
          <p className="muted small">Illustrative bank: the mortgage book starts at 100 units. Year 0 is the rate move. Prepayment values are demo choices, not calibrated.</p>
        </> : <p className="muted">{busy ? 'Running…' : ''}</p>}
      </section>
    </div>
  </div>;
}
