// SOT lab (Jesse, 30 Nov 2026; was the Rate lab): the six regulatory rate shocks of the Supervisory Outlier Test (EU RTS
// 2024/856 sizes) run through the whole model, with each desk open or closed loop. Every chart is the response: the run
// with the shock minus the same run without it, from the shock year on. No Covid, no crisis, a calm economy (the backend
// runs a shock alone). The rate steps of the former Rate lab are now the CEO's choices on the canvas.
import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { api } from './api';
import { ResponseView, type Pair, type Run } from './ResponseCharts';

type Loop = 'open' | 'closed';
const SHOCK_YEAR = 3;   // run year of the shock (1999.5), as on the canvas
export const SOT_NAMES = ['Parallel up', 'Parallel down', 'Steepener', 'Flattener', 'Short up', 'Short down'];
const SOT_HOW = ['+200 bp at every maturity', '−200 bp at every maturity', 'short rates down, long rates up', 'short rates up, long rates down', '+250 bp at the short end, fading with maturity', '−250 bp at the short end, fading with maturity'];

function overrides(scen: number, compIn: boolean, compLoop: Loop) {
  return { covid_scale: 0, funding_cut: 0, premium_pp: 0, income_hist: 0, shock_year: SHOCK_YEAR, shock_scen: scen,
    competitor: compIn ? 1 : 0, comp_gap_pp: 0, comp_t1_target_pct: 0, comp_desk: compLoop === 'closed' ? 1 : 0 } as Record<string, number>;
}

/** the run without and with the shock, for one loop setting */
function usePair(scen: number, compIn: boolean, me: Loop, comp: Loop, enabled = true) {
  const [res, setRes] = useState<Pair | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const turn = useRef(0);
  useEffect(() => {
    if (!enabled) { setRes(null); return; }
    const mine = ++turn.current;
    const t = window.setTimeout(() => {
      setBusy(true);
      const alm_on = me === 'closed';
      Promise.all([api<Run>('/bank/simulate', { overrides: overrides(0, compIn, comp), alm_on, housing_feedback: true }),
        api<Run>('/bank/simulate', { overrides: overrides(scen, compIn, comp), alm_on, housing_feedback: true })])
        .then(([base, step]) => { if (mine === turn.current) { setRes({ base, step }); setErr(''); } })
        .catch(e => { if (mine === turn.current) setErr((e as Error).message); })
        .finally(() => { if (mine === turn.current) setBusy(false); });
    }, 200);
    return () => clearTimeout(t);
  }, [scen, compIn, me, comp, enabled]);
  return { res, busy, err };
}

function Seg<T extends string | number>({ value, set, items, label }: { value: T; set: (v: T) => void; items: [T, string][]; label: string }) {
  return <div className="segmented small" role="group" aria-label={label}>{items.map(([k, t]) => <button key={String(k)} className={value === k ? 'active' : ''} aria-pressed={value === k} onClick={() => set(k)}>{t}</button>)}</div>;
}

export type LabRun = { overrides: Record<string, number>; alm: boolean; caption: string };
export function SotLab({ onClose, onCanvas }: { onClose: () => void; onCanvas?: (r: LabRun) => void }) {
  const [scen, setScen] = useState(2), [me, setMe] = useState<Loop>('open'), [comp, setComp] = useState<Loop | 'none'>('none'), [cmp, setCmp] = useState(true);
  const compIn = comp !== 'none', compLoop: Loop = comp === 'closed' ? 'closed' : 'open', other: Loop = me === 'open' ? 'closed' : 'open';
  const main = usePair(scen, compIn, me, compLoop), alt = usePair(scen, compIn, other, compLoop, cmp);
  const name = (l: Loop) => l === 'open' ? 'my desk open loop' : 'my desk closed loop';
  const caption = `SOT shock “${SOT_NAMES[scen - 1]}” (${SOT_HOW[scen - 1]}) in ${(1996.46 + SHOCK_YEAR).toFixed(1)}; my desk ${me === 'open' ? 'open loop' : 'closed loop'}, ${compIn ? `competitor's desk ${compLoop === 'open' ? 'open loop' : 'closed loop'}` : 'no competitor'}. Press Play.`;
  return <div className="rate-lab" role="dialog" aria-label="SOT lab">
    <header className="lab-head"><div><p className="eyebrow">Supervisory Outlier Test · the shocks through time</p><h2>SOT lab</h2></div>
      {(main.busy || alt.busy) && <LoaderCircle className="spin" size={18} aria-label="Running"/>}
      {onCanvas && <button className="primary small" onClick={() => onCanvas({ overrides: overrides(scen, compIn, compLoop), alm: me === 'closed', caption })}>Show on the canvas</button>}
      <button className="ghost" onClick={onClose} aria-label="Close SOT lab"><X size={16}/> Close</button></header>
    <div className="lab-body">
      <aside className="lab-controls">
        <p className="muted small">The six regulatory rate shocks (EU RTS 2024/856 sizes) move the market’s risk-free curve in {(1996.46 + SHOCK_YEAR).toFixed(1)}. Every chart shows the <b>change caused by the shock</b> (the run with it minus the same run without it). No crisis, no Covid, a calm economy.</p>
        <h4>1 · Which shock?</h4>
        <div className="lab-presets">{SOT_NAMES.map((n, i) => <button key={n} className={'ghost small' + (scen === i + 1 ? ' on' : '')} aria-pressed={scen === i + 1} onClick={() => setScen(i + 1)}><b>{n}</b>&nbsp;· {SOT_HOW[i]}</button>)}</div>
        <h4>2 · Who reacts?</h4>
        <p className="muted small"><b>Open loop:</b> the desk keeps its rates (only the curve’s moves pass through). <b>Closed loop:</b> the ALM desk moves its rates to bring Tier 1 and NSFR back to target.</p>
        <div className="lab-row"><span>My ALM desk</span><Seg label="My ALM desk" value={me} set={setMe} items={[['open', 'Open loop'], ['closed', 'Closed loop']]}/></div>
        <div className="lab-row"><span>Competitor</span><Seg label="Competitor" value={comp} set={setComp} items={[['none', 'Not there'], ['open', 'Open loop'], ['closed', 'Closed loop']]}/></div>
        <label className="check bk-toggle"><input type="checkbox" checked={cmp} onChange={e => setCmp(e.target.checked)}/> Also show {name(other)} (grey dashed)</label>
        <details className="lab-notes"><summary>What is in the model, and what is not</summary><ul className="muted small">
          <li>The official SOT values (ΔEVE, ΔNII per scenario) are on the canvas in the Financial sector’s SOT card; this lab shows how the shock works through the books over time.</li>
          <li>Each rate follows the shock at its own maturity: savings at the short end (half of the move passes on), firm loans at 10 years, mortgages at 30 years.</li>
          <li>Savers move 5.4% of deposits per pp the savings rate falls behind the alternatives, over about a year (Drechsler, Savov &amp; Schnabl 2017, US data).</li>
          <li>My Bank’s mortgage book has 10 vintages with a 10-year fixed rate: its income follows a rate move one vintage at a time (and faster through refinancing; see the Portfolio lab). The competitor’s book still reprices at once.</li>
          <li>The strength of the rate channel to house prices (× 110) is calibrated to DNB (2023): +2.5 pp mortgage rate gives about −14% house price after five years.</li>
        </ul></details>
      </aside>
      <section className="lab-results">
        {main.err && <p className="notice bad">{main.err}</p>}
        {main.res ? <ResponseView main={main.res} alt={alt.res} compIn={compIn} t0={SHOCK_YEAR} meName={name(me)} altName={name(other)}/> : <p className="muted">{main.busy ? 'Running…' : ''}</p>}
        <p className="muted small">Illustrative bank: the mortgage book starts at 100 units. Responses are differences against the same run without the shock; year 0 is the shock.</p>
      </section>
    </div>
  </div>;
}
