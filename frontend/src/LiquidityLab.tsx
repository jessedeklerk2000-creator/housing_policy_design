// Liquidity lab (Jesse, 4 Dec 2026, after the meeting with a large Dutch bank's economist: intraday liquidity). One month,
// hour by hour: what being the government's house bank (tax receipts and allowance payouts run through its accounts) does
// to the bank's reserves at the central bank. Separate from the canvas model, which steps in years and has no intraday
// liquidity; amounts here are € billions, not the canvas's model units.
//
// How the money moves (DSTA, treasury banking): every government bank account is zero-balanced at the end of each day
// against the State's account at DNB: a surplus is swept to it, a shortfall topped up from it. So:
//   house bank ON : taxes paid by other banks' customers come IN as reserves during the day; its own customers' payments stay
//                   inside; at the sweep the day's balance leaves for DNB. Payouts go out from its account in the morning,
//                   the top-up from DNB comes at the sweep, so the bank pre-funds them during the day.
//   house bank OFF: only its own customers' tax payments leave (as they pay), and its own customers' payouts come in.
// The end-of-day result is the same either way (except receipts after the sweep, which stay overnight): the effect is intraday.
import { useMemo, useState } from 'react';
import { X } from 'lucide-react';

const DAYS = 30, H = 24, N = DAYS * H;
// a 30-day month starting on a Wednesday (Claude's choice): the 20th is a Monday, the 24th a Friday, the 30th a Thursday
const weekday = (d: number) => (d + 2) % 7;                    // d = 0..29 -> 0 Mon .. 6 Sun (day 1 = Wednesday)
const working = (d: number) => weekday(d) < 5;
const LAST_WD = [...Array(DAYS).keys()].filter(working).pop()!;
const ALLOW_DAY = 19, WAGE_DAY = 23;                            // the 20th and the 24th (0-based)

// sourced totals (€ bn a year) and demo values; see the notes in the panel
const TAX_YEAR = 390;        // tax authority receipts 2025, Jaarrapportage Belastingdienst 2025
const ALLOW_YEAR = 21.6;     // allowances, toeslagjaar 2025 (answers to parliamentary questions)
const GROSS_WAGES = 429.5;   // gross wages 2025, CBS
type P = { share: number; emp: number; net: number; due: number; sweep: number; r0: number };
const DEF: P = { share: 0.35, emp: 0.30, net: 0.65, due: 0.7, sweep: 16.5, r0: 40 };

/** hourly reserves of the bank at the central bank (€ bn) and the government's balance at the bank, house bank on or off */
function simulate(p: P, house: boolean) {
  const r = new Float64Array(N + 1), gov = new Float64Array(N + 1); r[0] = p.r0;
  const taxM = TAX_YEAR / 12, allowM = ALLOW_YEAR / 12, wageM = GROSS_WAGES * p.net / 12;
  const restDays = [...Array(DAYS).keys()].filter(working).length - 1;
  const open = (h: number) => h >= 8 && h < 17;                // customer payments 08:00-17:00, evenly (Claude's choice)
  const hs = Math.floor(p.sweep), fs = p.sweep - hs;            // the sweep: in hour hs, after a share fs of that hour's payments
  let g = 0;
  for (let i = 0; i < N; i++) {
    const d = Math.floor(i / H), h = i % H; let flow = 0;
    // taxes paid: the due-date share on the last working day, the rest evenly over the other working days
    const taxDay = !working(d) ? 0 : d === LAST_WD ? p.due * taxM : (1 - p.due) * taxM / restDays, tax = open(h) ? taxDay / 9 : 0;
    const pay = (x: number) => { if (house) { flow += (1 - p.share) * x; g += x; } else flow -= p.share * x; };  // on: others' customers pay in, own stay inside; off: own customers pay out
    // allowances on the 20th and net wages on the 24th, one batch at 06:00
    if (d === ALLOW_DAY && h === 6) { if (house) { flow -= (1 - p.share) * allowM; g -= allowM; } else flow += p.share * allowM; }
    if (d === WAGE_DAY && h === 6) flow += (p.share - p.emp) * wageM;   // its households receive, its employers pay
    if (house && working(d) && h === hs) { pay(tax * fs); flow -= g; g = 0; pay(tax * (1 - fs)); }  // zero balancing against the State's account
    else pay(tax);
    r[i + 1] = r[i] + flow; gov[i + 1] = g;
  }
  return { r, gov };
}

function Chart({ series, from, to, unit, marks, label }: { series: { name: string; y: Float64Array; color: string; dash?: string }[]; from: number; to: number; unit: string; marks?: [number, string][]; label: string }) {
  const [hov, setHov] = useState<number | null>(null);
  const W = 760, Ht = 220, L = 46, R = 12, T = 12, B = 26, all = series.flatMap(s => Array.from(s.y.slice(from, to + 1)));
  let lo = Math.min(...all), hi = Math.max(...all); if (hi - lo < 1) { lo -= 0.5; hi += 0.5; } const m = (hi - lo) * 0.08; lo -= m; hi += m;
  const sx = (i: number) => L + (i - from) / (to - from) * (W - L - R), sy = (v: number) => T + (hi - v) / (hi - lo) * (Ht - T - B);
  const ticks = [...Array(5).keys()].map(k => lo + (hi - lo) * k / 4), span = to - from, day = span > 48;
  const xt = day ? [0, 5, 10, 15, 20, 25, 29].map(d => d * H) : [0, 6, 12, 18, 24].map(h => from + h);
  return <div className="liq-chart"><svg viewBox={`0 0 ${W} ${Ht}`} role="img" aria-label={label} onMouseLeave={() => setHov(null)}
    onMouseMove={e => { const b = (e.currentTarget as SVGSVGElement).getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W; setHov(Math.max(from, Math.min(to, Math.round(from + (x - L) / (W - L - R) * span)))); }}>
    {ticks.map(t => <g key={t}><line x1={L} x2={W - R} y1={sy(t)} y2={sy(t)} stroke="var(--line, #e3e7e5)"/><text x={L - 6} y={sy(t) + 4} textAnchor="end" className="mini-tick">{t.toFixed(hi - lo < 8 ? 1 : 0)}</text></g>)}
    {lo < 0 && hi > 0 && <line x1={L} x2={W - R} y1={sy(0)} y2={sy(0)} stroke="#c0392b" strokeDasharray="4 3"/>}
    {xt.map(i => <text key={i} x={sx(i)} y={Ht - 8} textAnchor={i === to ? 'end' : 'middle'} className="mini-tick">{day ? `day ${i / H + 1}` : `${String((i - from) % 24).padStart(2, '0')}:00`}</text>)}
    {marks?.filter(([i]) => i >= from && i <= to).map(([i, t]) => <g key={t}><line x1={sx(i)} x2={sx(i)} y1={T} y2={Ht - B} stroke="#b8c2bd" strokeDasharray="2 3"/><text x={sx(i) + (sx(i) > W - 90 ? -3 : 3)} y={T + 9} textAnchor={sx(i) > W - 90 ? 'end' : 'start'} className="mini-tick">{t}</text></g>)}
    {series.map(s => <polyline key={s.name} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} points={Array.from(s.y.slice(from, to + 1)).map((v, k) => `${sx(from + k)},${sy(v)}`).join(' ')}/>)}
    {hov != null && <g><line x1={sx(hov)} x2={sx(hov)} y1={T} y2={Ht - B} stroke="#6b746f"/>
      {series.map(s => <circle key={s.name} cx={sx(hov)} cy={sy(s.y[hov])} r={4} fill={s.color} stroke="#fff" strokeWidth={2}/>)}</g>}
  </svg>
  <div className="liq-legend">{series.map(s => <span key={s.name}><i style={{ background: s.color }}/>{s.name}{hov != null && <b> {s.y[hov].toFixed(1)}</b>}</span>)}
    <span className="muted">{hov != null ? `day ${Math.floor(hov / H) + 1}, ${String(hov % H).padStart(2, '0')}:00 · ` : ''}{unit}</span></div></div>;
}

export function LiquidityLab({ onClose }: { onClose: () => void }) {
  const [p, setP] = useState<P>(DEF), [zoom, setZoom] = useState<'tax' | 'allow' | 'wage'>('tax');
  const on = useMemo(() => simulate(p, true), [p]), off = useMemo(() => simulate(p, false), [p]);
  const set = (k: keyof P, v: number) => setP(o => ({ ...o, [k]: v }));
  const zd = zoom === 'tax' ? LAST_WD : zoom === 'allow' ? ALLOW_DAY : WAGE_DAY, from = zd * H, to = from + H;
  const min = (a: Float64Array) => Math.min(...a), max = (a: Float64Array) => Math.max(...a);
  const peak = max(on.r.slice(from, to + 1)) - on.r[from], gap = Math.max(...Array.from(on.r).map((v, i) => v - off.r[i])), dip = Math.min(...Array.from(on.r).map((v, i) => v - off.r[i]));
  const overnight = max(on.gov.filter((_, i) => i % H === 23));
  const marks: [number, string][] = [[ALLOW_DAY * H, 'allowances (20th)'], [WAGE_DAY * H, 'wages (24th)'], [LAST_WD * H, 'tax due date']];
  const slider = (k: keyof P, label: string, lo: number, hi: number, step: number, show: (v: number) => string, hint: string) =>
    <label className="lab-slider"><span>{label}: <b>{show(p[k] as number)}</b></span><input type="range" min={lo} max={hi} step={step} value={p[k] as number} aria-label={label} onChange={e => set(k, Number(e.target.value))}/><small>{hint}</small></label>;
  return <div className="rate-lab" role="dialog" aria-label="Liquidity lab">
    <header className="lab-head"><div><p className="eyebrow">Intraday liquidity · one month, hour by hour</p><h2>Liquidity lab: the government’s house bank</h2></div>
      <button className="ghost" onClick={onClose} aria-label="Close Liquidity lab"><X size={16}/> Close</button></header>
    <div className="lab-body">
      <aside className="lab-controls">
        <p className="muted small">My Bank becomes the house bank of the tax authority and the allowances office: their payments now run through its accounts. Every evening the government’s accounts are swept to zero into the State’s account at the central bank. What changes for My Bank’s <b>reserves at the central bank</b> during the day? Blue: house bank; grey dashed: not the house bank.</p>
        <h4>My Bank</h4>
        {slider('share', 'Its customers’ share of all payments', 0.1, 0.6, 0.05, v => `${Math.round(v * 100)}%`, 'Demo value for a large Dutch bank (Claude’s choice)')}
        {slider('emp', 'Its employers’ share of the wage bill', 0.1, 0.6, 0.05, v => `${Math.round(v * 100)}%`, 'Below the share above: on payday more wages come in than go out (demo)')}
        {slider('r0', 'Reserves at the start of the month', 0, 100, 5, v => `€${v} bn`, 'Demo value')}
        <h4>The month</h4>
        {slider('due', 'Taxes paid on the due date', 0, 0.95, 0.05, v => `${Math.round(v * 100)}%`, 'Share of the month’s taxes paid on the last working day (demo; wage tax and VAT fall due at the end of a period)')}
        {slider('net', 'Net wage ÷ gross wage', 0.5, 0.8, 0.05, v => `${Math.round(v * 100)}%`, 'Demo value; gross wages €429.5 bn a year (CBS)')}
        {slider('sweep', 'Sweep to the central bank at', 15, 18, 0.5, v => `${Math.floor(v)}:${v % 1 ? '30' : '00'}`, 'Taxes paid after the sweep stay at My Bank overnight')}
        <details className="lab-notes" open><summary>Sources and assumptions</summary><ul className="muted small">
          <li>Tax receipts €390 bn a year (tax authority annual report 2025); allowances €21.6 bn a year, paid around the 20th (allowances office); a large Dutch bank handles about 99% of the tax authority’s payments, ~275 million a year, since 1 May 2026.</li>
          <li>Zero balancing: every government account ends the day at zero against the State’s account at the central bank (DSTA, treasury banking). The top-up of payouts comes at the sweep (Claude’s reading; to check with the bank).</li>
          <li>Wages on the 24th: customary, not a statistic. Customer payments 08:00–17:00, evenly; payouts and wages in one batch at 06:00 (Claude’s choices).</li>
          <li>Not modelled: payments between customers (they net out on average), fees, intraday credit costs (free but collateralised in the Eurosystem).</li>
        </ul></details>
      </aside>
      <section className="lab-results">
        <div className="liq-stats">
          <div><b>{peak >= 0 ? '+' : ''}{peak.toFixed(1)}</b><span>€ bn extra reserves at the peak of the tax due date (house bank on)</span></div>
          <div><b>{gap.toFixed(1)}</b><span>€ bn largest gain against house bank off (in the month)</span></div>
          <div><b>{dip.toFixed(1)}</b><span>€ bn largest shortfall against house bank off (pre-funding payouts)</span></div>
          <div><b>{overnight.toFixed(1)}</b><span>€ bn government money left overnight (after the sweep)</span></div>
          <div><b>{min(on.r).toFixed(1)} / {min(off.r).toFixed(1)}</b><span>€ bn lowest reserves, house bank on / off</span></div>
        </div>
        <h3 className="lab-sub">My Bank’s reserves at the central bank, the whole month</h3>
        <Chart label="Reserves over the month" unit="€ bn" marks={marks} from={0} to={N} series={[{ name: 'House bank on', y: on.r, color: '#2e5d8f' }, { name: 'House bank off', y: off.r, color: '#8a948f', dash: '5 3' }]}/>
        <p className="muted small">End of each day: the same with and without (apart from money paid after the sweep). The difference is <b>during the day</b>.</p>
        <h3 className="lab-sub">One day, hour by hour <span className="segmented small" role="group" aria-label="Which day">{([['tax', 'Tax due date'], ['allow', 'Allowances (20th)'], ['wage', 'Wages (24th)']] as const).map(([k, t]) =>
          <button key={k} className={zoom === k ? 'active' : ''} aria-pressed={zoom === k} onClick={() => setZoom(k)}>{t}</button>)}</span></h3>
        <Chart label="Reserves during one day" unit="€ bn" from={from} to={to} series={[{ name: 'House bank on', y: on.r, color: '#2e5d8f' }, { name: 'House bank off', y: off.r, color: '#8a948f', dash: '5 3' }]}/>
        <h3 className="lab-sub">Government money held at My Bank (before the sweep)</h3>
        <Chart label="Government balance at My Bank" unit="€ bn" marks={marks} from={0} to={N} series={[{ name: 'Government accounts at My Bank', y: on.gov, color: '#b9770e' }]}/>
      </section>
    </div>
  </div>;
}
