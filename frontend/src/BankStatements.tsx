// ALM Reporting (25 Nov 2026): the bank's financial statements and metrics, live at the canvas's time cursor.
// Structure after Q. Emanuels' DynaBI statement network (statement blocks of sections and accounts; each account opens
// into its formula, inputs and source); content after Menkveld (2025) Fig. 2-2/2-3 and the bank netlist
// (backend/housing/bank_ledger.py). Values with total assets = 100 at the start (or EUR bn, money.ts), flows per year.
import { createContext, useContext, useEffect, useState, type ReactElement } from 'react';
import { AtContext, readTrace } from './ModelMap';
import type { Ledger, Result } from './types';
import { money, setEuro, useEuro } from './money';

const TOTALS = new Set(['assets', 'liabilities', 'liab_equity', 'interest_income', 'interest_expense', 'nii', 'net_profit', 'retained', 'equity', 'tier1', 'nsfr', 'cf_operating', 'cf_financing', 'cf_net']);
const CHECKS = new Set(['balance_check', 'equity_check', 'cf_check']);
const TARGET: Record<string, string> = { tier1: 't1', nsfr: 'nsfr', nii: 'nii' };  // nii: only with the NII desk (My Bank)   // account -> the ALCO target trace (Bank_target_* / Comp_target_*)
const MINUS: Record<string, string[]> = {
  nii: ['interest_expense'], net_profit: ['impairments'], retained: ['dividend'], retained_cum: ['dividend_cum'], balance_check: ['liab_equity'], equity_check: ['equity'], cf_check: ['reserves'],
};
// A9 (M. Mendel): calmer statements. Hidden until "show all lines": the checks, lines that are zero over the whole run,
// and the intermediate metrics (each still reachable by opening the ratio it feeds)
const DETAIL = new Set(['rw_mortgages', 'rwa', 'asf', 'rsf']);
const RATIO_OVER: Record<string, string> = { tier1: 'rwa', nsfr: 'rsf', leverage: 'assets', roe: 'equity', ltd: 'savings' };

// The signals from the statements into the metrics (what ALM Reporting reads off the sheet)
export const KEY_INPUTS: [string, string][] = [['equity', 'equity'], ['mortgages', 'mortgages'], ['firm_loans', 'loans to firms'], ['savings', 'savings'], ['interbank', 'other banks'], ['assets', 'total assets'], ['net_profit', 'net profit']];

// Where a number comes from in the model (Jesse, 3 Dec 2026: 'show where these flows come from'): the lines on the
// canvas behind a statement line. An opened line lists them under its formula, and the canvas lights them up (the
// lines of every account it is built from, followed down through its inputs).
const ORIGIN: Record<string, [string, string]> = {
  mortgages: ['mortgage', 'Mortgages line: new lending and prepayments (housing market: movers, house prices)'],
  ii_mortgages: ['mortgage', 'Mortgages line, channel 2: mortgage interest'],
  savings: ['deposit', 'Deposits line: households’ savings'],
  ie_savings: ['deposit', 'Deposits line, channel 2: savings interest'],
  firm_loans: ['firm', 'Loans line: loans to firms'],
  ii_firms: ['firm', 'Loans line, channel 2: loan interest'],
  interbank: ['interbank', 'Interbank line: funding from other banks (the financial crisis)'],
  cb_borrowing: ['interbank', 'Interbank line: the central bank'],
  ie_interbank: ['interbank', 'Interbank line, channel 2: interbank interest'],
  ii_reserves: ['interbank', 'Interbank line: the risk-free rate on reserves'],
  rw_mortgages: ['house', 'Housing market: the house price sets the LTV, which sets the DNB risk weight'],
  impairments: ['house', 'Housing market: losses on loans under water (house price)'],
};
// the statements' net profit reaches equity through cumulative lines; follow it there
const VIA: Record<string, string[]> = { equity: ['net_profit'], retained_cum: ['net_profit'], net_profit: ['nii', 'impairments'] };
export const OriginCtx = createContext<(owner: string, lines: string[], accts?: Record<string, string[]>) => void>(() => {});
// statement lines an opened line is built from (3 Dec 2026, Jesse: 'Tier 1 and NSFR light the same lines; show the
// balance-sheet numbers, there is the difference'): account id -> the opened lines' tags, per bank ('me' / 'comp')
export const LitAcctCtx = createContext<{ me: Record<string, string[]>; comp: Record<string, string[]> }>({ me: {}, comp: {} });
const TAG: Record<string, string> = { tier1: 'Tier 1', nsfr: 'NSFR', rwa: 'RWA', asf: 'ASF', rsf: 'RSF', leverage: 'Leverage', ltd: 'LtD', lcr: 'LCR' };
// stops at balance-sheet lines (stop): Tier 1 = equity ÷ (risk weight × mortgages + loans to firms), not everything that
// ever fed equity
function inputsOf(id: string, accounts: Record<string, { inputs: string[] }>, stop: Set<string>, seen = new Set<string>()): string[] {
  if (seen.has(id)) return []; seen.add(id);
  return (accounts[id]?.inputs ?? []).flatMap(i => [i, ...(stop.has(i) ? [] : inputsOf(i, accounts, stop, seen))]);
}
function originsOf(id: string, accounts: Record<string, { inputs: string[] }>, seen = new Set<string>()): string[] {
  if (seen.has(id)) return []; seen.add(id);
  const own = ORIGIN[id] ? [id] : [];
  return [...own, ...[...(accounts[id]?.inputs ?? []), ...(VIA[id] ?? [])].flatMap(i => originsOf(i, accounts, seen))];
}

export function BankStatements({ part = 'all', only, comp = false, compare = false, autoPlots, gov = false }: { part?: 'all' | 'statements' | 'ratios'; only?: string; comp?: boolean; compare?: boolean; autoPlots?: string[]; gov?: boolean }) {  // gov: the Tax administration's books (9 Dec 2026)  // comp: the competitor's statements; compare: plots show both banks (30 Nov 2026)
  const { result, at } = useContext(AtContext);
  const euro = useEuro();
  const alt = useContext(AltCtx);   // compare the control laws (11 Dec 2026): the same run with My Bank's other desk
  const litAll = useContext(LitAcctCtx);
  const [all, setAll] = useState(false), [open, setOpen] = useState<Set<string>>(new Set()), [plots, setPlots] = useState<Set<string>>(new Set()), [drag, setDrag] = useState<Record<string, [number, number]>>({});
  const [cmpK, setCmpK] = useState<Set<string>>(new Set());  // compare per plot card (30 Nov 2026)
  // plots a tour step opens (account ids of this statement)
  const autoKey = (autoPlots ?? []).join(',');
  useEffect(() => { if (only && autoKey) setPlots(new Set(autoKey.split(',').map(id => `${only}/${id}`))); }, [only, autoKey]);
  const other = comp ? 'Ledger:' : 'LedgerC:', hasOther = (id: string) => !gov && !!result && !!readTrace(result, other + id)?.some(x => x != null && x !== 0);
  const L: Ledger | undefined = gov ? result?.ledger_gov : comp ? result?.ledger_comp : result?.ledger, PRE = gov ? 'LedgerG:' : comp ? 'LedgerC:' : 'Ledger:';
  const report = useContext(OriginCtx), owner = (gov ? 'g:' : comp ? 'c:' : '') + (only ?? part), openKey = [...open].sort().join('|');
  useEffect(() => { if (!L) return; const ids = [...new Set([...open].flatMap(k => originsOf(k.split('/').pop()!, L.accounts)))];
    const balIds = new Set((L.groups.find(g => g.id === 'balance')?.sections ?? []).flatMap(x => x.accounts));
    const accts: Record<string, string[]> = {};
    for (const k of open) { const id = k.split('/').pop()!, tag = TAG[id] ?? L.accounts[id]?.label ?? id; for (const i of inputsOf(id, L.accounts, balIds)) (accts[i] ??= []).includes(tag) || accts[i].push(tag); }
    report(owner, [...new Set(ids.map(i => ORIGIN[i][0]))], accts); }, [openKey, L, owner, report]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => report(owner, []), [owner, report]);
  if (!result || !L) return <div className="stmt-empty">Run the simulation to see the statements.</div>;
  const mk = (id: string) => money(L.accounts[id]?.unit ?? '', euro);   // 100 basis or EUR bn (money.ts)
  const val = (id: string) => { const t = readTrace(result, PRE + id), x = t ? t[at] : undefined; return x == null ? x : x * mk(id).k; };
  const series = (id: string) => { const t = readTrace(result, PRE + id) ?? [], k = mk(id).k; return k === 1 ? t : t.map(x => x == null ? x : x * k); };
  const unit = (id: string) => mk(id).unit;
  const show = (id: string, x?: number) => x === undefined || x === null ? '–'
    : unit(id).startsWith('%') ? `${x.toFixed(2)}%` : unit(id) === 'pp' ? `${x.toFixed(2)} pp` : (Math.abs(x) < 0.005 ? '0.00' : (x < 0 ? '−' : '') + Math.abs(x).toFixed(2));
  const flip = (set: typeof setOpen) => (k: string) => set(o => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const toggle = flip(setOpen), togglePlot = flip(setPlots);
  const year = result.year[at];

  const row = (id: string, path: string, depth: number, op = ''): ReactElement => {
    const a = L.accounts[id], x = val(id), k = path + '/' + id, isOpen = open.has(k), check = CHECKS.has(id);
    // bar: share of the largest value of this account over the run (same idea as DynaBI's account bars)
    // A10: one fixed scale over the run (max |value|); an account that never changes sign uses the whole width, so the
    // bar moves twice as far for the same change
    const s = series(id), scale = Math.max(1e-9, ...s.map(v => Math.abs(v ?? 0))), both = s.some(v => (v ?? 0) < -1e-9) && s.some(v => (v ?? 0) > 1e-9);
    const half = both ? 50 : 100, w = check ? 0 : Math.min(half, Math.abs(x ?? 0) / scale * half), left = both ? ((x ?? 0) < 0 ? 50 - w : 50) : (x ?? 0) < 0 ? 100 - w : 0;
    // B1: a DNB threshold: the value red below its minimum (ok = undefined: no verdict, as for normal lines)
    const ok = check ? Math.abs(x ?? 0) < 0.01 : a.minimum !== undefined && x != null && x < a.minimum ? false : undefined;
    // a plotted value: the plot to the right of its line (Jesse, 25 Nov 2026)
    return <div key={k} className={'stmt-entry' + (depth ? ' sub' : '')}>
      <div className={'stmt-line' + (plots.has(k) ? ' plotted' : '')}><button className={'stmt-row' + (TOTALS.has(id) && !depth ? ' total' : '') + (check ? ' check' : '')} onClick={() => toggle(k)} title={a.formula}>
        <span className="stmt-op">{op}</span>
        <span className="stmt-label">{a.label}{depth === 0 && (comp ? litAll.comp : litAll.me)[id]?.map(t => <i key={t} className={'stmt-tag tag-' + t.replace(/\W/g, '').toLowerCase()} title={`${a.label} is part of ${t}`}>{t}</i>)}</span>
        <span className="stmt-bar">{depth === 0 && !check && <i className={(x ?? 0) < 0 ? 'neg' : ''} style={{ left: `${left}%`, width: `${w}%` }}/>}</span>
        <b className={'stmt-val' + (ok === undefined ? '' : ok ? ' ok' : ' bad') + (plots.has(k) ? ' plotted' : '')} role="button" title="Click to plot over time" onClick={ev => { ev.stopPropagation(); togglePlot(k); }}>{show(id, x)}{check && ok !== undefined && (ok ? ' ✓' : ' ✗')}</b>
        <span className="stmt-fold">{isOpen ? '−' : '+'}</span>
      </button>
      {plots.has(k) && <div className="stmt-plot-card nodrag nopan" style={drag[k] ? { transform: `translate(${drag[k][0]}px, ${drag[k][1]}px)` } : undefined}>
        {/* header: the item; drag it to move the card (Jesse) */}
        <div className="stmt-plot-head" onPointerDown={ev => { ev.stopPropagation(); ev.preventDefault(); const el = ev.currentTarget, card = el.parentElement!, z = card.getBoundingClientRect().width / card.offsetWidth || 1;
          const x0 = ev.clientX, y0 = ev.clientY, d0 = drag[k] ?? [0, 0]; el.setPointerCapture(ev.pointerId);
          const move = (e: PointerEvent) => setDrag(o => ({ ...o, [k]: [d0[0] + (e.clientX - x0) / z, d0[1] + (e.clientY - y0) / z] }));
          const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
          el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); }}>
          <b>{a.label}</b>{hasOther(id) && <button className={'stmt-cmp' + (compare || cmpK.has(k) ? ' on' : '')} aria-pressed={compare || cmpK.has(k)} title={`Show ${comp ? 'My Bank' : 'the competitor'} on the same plot`} aria-label={`Compare ${a.label} with ${comp ? 'My Bank' : 'the competitor'}`}
            onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setCmpK(o => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; }); }}>⇄ compare</button>}
          <button aria-label={`Close plot ${a.label}`} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); togglePlot(k); }}>×</button></div>
        <StmtPlot y={s} at={at} years={result.year} unit={unit(id)} label={a.label} min={a.minimum} target={TARGET[id] ? readTrace(result!, (comp ? 'Comp_target_' : 'Bank_target_') + TARGET[id]) ?? undefined : undefined} targetLabel={!comp && id !== 'nii' && readTrace(result!, 'Bank_target_nii') ? 'floor' : 'target'} y2={alt && !gov ? readTrace(alt.result, PRE + id)?.map(v => v == null ? v : v * mk(id).k) ?? undefined : compare || cmpK.has(k) ? readTrace(result!, other + id)?.map(v => v == null ? v : v * mk(id).k) ?? undefined : undefined} names={alt && !gov ? alt.names : comp ? ['Competitor', 'My Bank'] : ['My Bank', 'Competitor']}/></div>}</div>
      {isOpen && <div className="stmt-drill">
        <div className="stmt-formula">{a.label} = {a.formula}</div>
        {(() => { const o = [...new Set(originsOf(id, L.accounts))]; return o.length ? <div className="stmt-origin"><b>From the model</b> (lit on the canvas): {o.map(i => <span key={i}>{ORIGIN[i][1]}</span>)}</div> : null; })()}
        {a.inputs.filter(i => L.accounts[i]).map(i => row(i, k, depth + 1, RATIO_OVER[id] === i ? '÷' : MINUS[id]?.includes(i) ? '−' : '+'))}
        <div className="stmt-source">{unit(id)} · {a.source}{a.minimum !== undefined ? ` · minimum ${a.minimum}% (regulatory threshold)` : ''}{a.note ? ` · ${a.note}` : ''}</div>
      </div>}
    </div>;
  };
  const zeroRun = (id: string) => series(id).every(v => Math.abs(v ?? 0) < 1e-6);
  const shown = (id: string) => all || !(CHECKS.has(id) || DETAIL.has(id) || (!gov && zeroRun(id)));   // the government's lines show at 0 too
  const more = (ids: string[]) => { const n = ids.filter(id => CHECKS.has(id) || DETAIL.has(id) || (!gov && zeroRun(id))).length;
    return n ? null : null; };   // 11 Dec 2026 (Jesse): no 'show more' link; the header's dropdown chooses main or all lines
  const detail = <select className="stmt-detail" aria-label="Lines shown" value={all ? 'all' : 'main'} onChange={e => setAll(e.target.value === 'all')} onClick={e => e.stopPropagation()}>
    <option value="main">Main lines</option><option value="all">All lines</option></select>;
  const unitSwitch = <span className="segmented small stmt-units" role="group" aria-label="Amounts in">
    <button className={!euro ? 'active' : ''} aria-pressed={!euro} title="Total assets at the start = 100" onClick={() => setEuro(false)}>100</button>
    <button className={euro ? 'active' : ''} aria-pressed={euro} title="Euros: 100 = EUR 668.6 bn, the total assets of a large Dutch bank (Interim Report H1 2026)" onClick={() => setEuro(true)}>€ bn</button></span>;
  const block = (gid: string) => {
    const g = L.groups.find(x => x.id === gid); if (!g) return null;  // e.g. the equity statement, removed 26 Nov 2026
    const ids = g.sections.flatMap(x => x.accounts);
    if (gid === 'balance') {
      const side = (s: string) => g.sections.filter(x => x.side === s);
      return <article className="stmt-block stmt-balance" key={gid}>
        <h4>{g.label}{unitSwitch}{detail}</h4>
        <div className="stmt-cols">
          <div><div className="stmt-side">Assets</div>{side('debit').map(sec => <section key={sec.label}>{sec.accounts.filter(shown).map(a => row(a, gid, 0))}</section>)}</div>
          <div><div className="stmt-side">Liabilities and equity</div>{side('credit').map(sec => <section key={sec.label}>{sec.accounts.filter(shown).map(a => row(a, gid, 0))}</section>)}</div>
        </div>
        {side('').map(sec => <section key={sec.label}>{sec.accounts.filter(shown).map(a => row(a, gid, 0))}</section>)}
        {more(ids)}
      </article>;
    }
    return <article className={'stmt-block stmt-' + gid} key={gid}>
      <h4>{g.label}{gid === 'income' ? <small> · per year</small> : gid === 'equity' ? <small> · since the start</small> : null}{gid !== 'ratios' && unitSwitch}{detail}</h4>
      {g.sections.map(sec => { const acc = sec.accounts.filter(shown); return acc.length ? <section key={sec.label}><div className="stmt-sec">{sec.label}</div>{acc.map(a => row(a, gid, 0))}</section> : null; })}
      {more(ids)}
    </article>;
  };
  const link = (from: string, to: string) => { const l = L.links.find(x => x[0] === from && x[1] === to); return l ? <div className="stmt-link">{l[2]} →</div> : null; };
  if (only) return <div className="bank-statements single nodrag">{block(only)}</div>;
  if (part === 'ratios') return <div className="bank-statements key-only nodrag nowheel">{block('ratios')}</div>;
  const signals = <div className="stmt-signals" aria-label="Signals into the metrics">
    {KEY_INPUTS.map(([id, name]) => <div key={id} className="stmt-signal"><span>{name}</span><b>{show(id, val(id))}</b><i/></div>)}
  </div>;
  return <div className="bank-statements nodrag nowheel">
    <div className="stmt-head"><b>Financial statements · {year.toFixed(1)}</b><small>{euro ? '€ bn (total assets at the start: 668.6).' : 'Total assets at the start = 100.'} Click a line for its formula and source, a number to plot it. {L.basis}</small></div>
    <div className={'stmt-grid' + (part === 'statements' ? ' no-key' : '')}>
      <div className="stmt-col">{block('income')}{block('equity')}{L.groups.some(g => g.id === 'cashflow') && block('cashflow')}</div>
      <div className="stmt-col">{link('income', 'balance')}{block('balance')}</div>
      {part === 'all' && <>{signals}<div className="stmt-col stmt-key">{block('ratios')}{block('portfolio')}</div></>}
    </div>
  </div>;
}

/** A line over the run with the Play cursor (clicked number on a statement). */
// y2: the other bank's same account (compare); My Bank blue, the competitor amber, each in its own colour whichever box plots it
/** The same run with My Bank's other control law, for the plots (Bank.tsx provides it while 'compare control laws' is on). */
export const AltCtx = createContext<{ result: Result; names: [string, string] } | null>(null);

export function StmtPlot({ y, at, years, unit, label, min, y2, names, raw, target, targetLabel = 'target' }: { y: (number | null)[]; at: number; years: number[]; unit: string; label: string; min?: number; y2?: (number | null)[]; names?: [string, string]; raw?: boolean; target?: (number | null)[]; targetLabel?: string }) {  // raw: two lines in their own units, never indexed (4 Dec 2026)
  // compare with very different levels (My Bank 126% against 41%): both as an index, start = 100, so both moves show (30 Nov 2026)
  const first = (a: number[]) => a.find(Number.isFinite) ?? NaN, raw1 = y.map(v => v ?? NaN), raw2 = y2?.map(v => v ?? NaN);
  const f1 = first(raw1), f2 = raw2 ? first(raw2) : NaN;
  // compare: always as an index, start = 100 (Jesse, 2 Dec 2026: mixing index and levels was confusing); a line that starts at 0 or
  // with opposite signs cannot be indexed and stays in levels
  const indexed = !raw && !!raw2 && Number.isFinite(f1) && Number.isFinite(f2) && f1 * f2 > 0;
  const W = 330, H = 96, pad = 6, ok = indexed ? raw1.map(v => 100 * v / f1) : raw1, ok2 = indexed ? raw2!.map(v => 100 * v / f2) : raw2, fin = [...ok, ...(ok2 ?? [])].filter(Number.isFinite);
  if (!fin.length) return null;
  // the ALCO target as a dashed line instead of the regulatory minimum (Jesse, 4 Dec 2026: the minimum line squeezed the
  // steering into a flat line); the minimum stays in the value colour and the source line. Not in compare (index) mode.
  const tg = !ok2 && target ? target.map(v => v ?? NaN) : undefined, tgFin = tg?.filter(Number.isFinite) ?? [];
  void min;
  let lo = Math.min(...fin, ...tgFin), hi = Math.max(...fin, ...tgFin); { const mid = (lo + hi) / 2, minSpan = Math.max(0.01, 1e-3 * Math.abs(mid));  // a series at rest: solver noise (±0.0002) must not fill the card as steps (Jesse, 3 Dec 2026)
    if (hi - lo < minSpan) { lo = mid - minSpan / 2; hi = mid + minSpan / 2; } }
  // a minimum range of ±2.5% of the level (30 Nov 2026): a nearly flat line (0.92 to 0.93) no longer looks like a jump
  { const mid = (hi + lo) / 2, half = Math.max((hi - lo) / 2, 0.025 * Math.abs(mid)); lo = mid - half; hi = mid + half; }
  const m = (hi - lo) * 0.1; lo -= m; hi += m;
  const sx = (i: number) => pad + i / (y.length - 1) * (W - 2 * pad), sy = (v: number) => H - 16 - (v - lo) / (hi - lo) * (H - 26);
  const pts = (a: number, b: number, arr = ok) => arr.slice(a, b).map((v, i) => Number.isFinite(v) ? `${sx(a + i)},${sy(v)}` : '').filter(Boolean).join(' ');
  const COLS: Record<string, string> = { 'My Bank': '#2e5d8f', Competitor: '#b9770e', 'NII desk': '#1e8449', 'Tier 1 & NSFR desk': '#7d3c98' }, c1 = ok2 && names ? COLS[names[0]] : undefined, c2 = names ? COLS[names[1]] ?? '#8a948f' : '#b9770e';  // a reference line without a bank colour: grey (was undefined: a black dot without a line, 4 Dec 2026)
  const f = (v: number) => Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2);
  return <div className="stmt-plot"><svg width={W} height={H} role="img" aria-label={`${label} over time`}>
    {lo < 0 && hi > 0 && <line x1={pad} x2={W - pad} y1={sy(0)} y2={sy(0)} stroke="#d5dbd8"/>}
    {tg && tgFin.length > 0 && <g><polyline fill="none" stroke="#8a948f" strokeWidth={1.5} strokeDasharray="5 3" points={pts(0, y.length, tg)}/><text x={pad + 2} y={sy(tg.find(Number.isFinite)!) - 3} className="mini-tick" fill="#6b746f">{targetLabel}</text></g>}
    {ok2 && <><polyline fill="none" stroke={c2} strokeOpacity={0.25} strokeWidth={2} points={pts(0, y.length, ok2)}/><polyline fill="none" stroke={c2} strokeWidth={2} points={pts(0, at + 1, ok2)}/>
      {Number.isFinite(ok2[at]) && <circle cx={sx(at)} cy={sy(ok2[at])} r={3.5} fill={c2}/>}</>}
    <polyline fill="none" style={{ stroke: c1 ?? "var(--plot, #3f9a1f)" }} strokeOpacity={0.25} strokeWidth={2} points={pts(0, y.length)}/>
    <polyline fill="none" style={{ stroke: c1 ?? "var(--plot, #3f9a1f)" }} strokeWidth={2} points={pts(0, at + 1)}/>
    {Number.isFinite(ok[at]) && <circle cx={sx(at)} cy={sy(ok[at])} r={3.5} style={{ fill: c1 ?? "var(--plot, #3f9a1f)" }}/>}
    <text x={W - pad} y={11} textAnchor="end" className="mini-tick">{f(hi - m)}</text><text x={W - pad} y={H - 18} textAnchor="end" className="mini-tick">{f(lo + m)}</text>
    <text x={pad} y={H - 3} className="mini-tick">{years[0].toFixed(0)}</text><text x={W - pad} y={H - 3} textAnchor="end" className="mini-tick">{years[years.length - 1].toFixed(0)}</text>
  </svg><small>{indexed ? <b>Index, start = 100</b> : ok2 && !raw ? `${unit} (starts at 0: no index)` : unit}{ok2 && names && <> · <b style={{ color: c1 }}>{names[0]} {indexed && Number.isFinite(ok[at]) ? f(ok[at]) : Number.isFinite(raw1[at]) ? f(raw1[at]) : '–'}</b> · <b style={{ color: c2 }}>{names[1]} {indexed && ok2 && Number.isFinite(ok2[at]) ? f(ok2[at]) : raw2 && Number.isFinite(raw2[at]) ? f(raw2[at]) : '–'}</b>{indexed && <> <span className="muted">(now {Number.isFinite(raw1[at]) ? f(raw1[at]) : '–'} · {raw2 && Number.isFinite(raw2[at]) ? f(raw2[at]) : '–'} {unit})</span></>}</>}</small></div>;
}
