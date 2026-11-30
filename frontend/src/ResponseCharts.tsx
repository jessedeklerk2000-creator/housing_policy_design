// Response plots (30 Nov 2026, from the former Rate lab): the run with an event (the CEO's choices, or an SOT rate shock)
// minus the same run without it, from the event on, so the slow drift of the housing netlist drops out. Used by the side
// panel (effect of the CEO's choices) and by the SOT lab.
import { useMemo } from 'react';
import { Chart, type Line } from './Chart';

type Series = (number | null)[];
export interface Run { ok: boolean; breakdown_year: number | null; t_years: number[]; [k: string]: unknown }
export type Pair = { base: Run; step: Run };

const COL = { me: '#145a32', comp: '#8a5a06', alt: '#8a948f', mortgage: '#b9851c', savings: '#1f6fc4', firm: '#2e7d32' };
export const fmtd = (v: number | null | undefined, d = 2) => { if (v == null || !isFinite(v)) return '–'; const r = +v.toFixed(d); return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(d)}`; };

const diff = (r: Pair, k: string, rel = false): (number | null)[] => {
  const a = r.base[k] as Series | undefined, b = r.step[k] as Series | undefined;
  if (!a || !b) return [];
  return b.map((v, i) => v == null || a[i] == null ? null : rel ? 100 * (v / (a[i] as number) - 1) : v - (a[i] as number));
};

/** main: the pair to show; alt: the same event with the other loop setting (grey dashed); t0: the event's year (run years) */
export function ResponseView({ main, alt, compIn, t0, meName = 'this run', altName = '', compact = false }: { main: Pair; alt?: Pair | null; compIn: boolean; t0: number; meName?: string; altName?: string; compact?: boolean }) {
  const xs = (r: Run) => r.t_years.map(t => +(t - t0).toFixed(2));
  const valueAt = (r: Pair, k: string, yrs: number, rel = false) => { const x = xs(r.step), i = x.findIndex(t => t >= yrs - 1e-6); return i < 0 ? null : diff(r, k, rel)[i]; };
  const charts = useMemo(() => {
    const x = xs(main.step), ax = alt ? xs(alt.step) : [];
    const one = (k: string, rel = false, color = COL.me): Line[] => [
      ...(alt ? [{ name: altName, x: ax, y: diff(alt, k, rel) as number[], color: COL.alt, dash: 'dash', width: 1.8 }] : []),
      { name: meName, x, y: diff(main, k, rel) as number[], color, width: 2.4 }];
    return {
      rates: [{ name: 'My mortgage rate', x, y: diff(main, 'mortgage_rate_pct') as number[], color: COL.mortgage, width: 2.4 },
        { name: 'My savings rate', x, y: diff(main, 'savings_rate_pct') as number[], color: COL.savings, width: 2.4 },
        ...(compIn ? [{ name: 'Competitor mortgage rate', x, y: diff(main, 'comp_mortgage_rate_pct') as number[], color: COL.mortgage, dash: 'dot', width: 2 },
          { name: 'Competitor savings rate', x, y: diff(main, 'comp_savings_rate_pct') as number[], color: COL.savings, dash: 'dot', width: 2 }] : [])],
      dep: one('deposits'), book: one('mortgage_book'), ib: one('interbank'), price: one('price_index', true), nii: one('nii'),
      t1: one('tier1_pct'), nsfr: one('nsfr_pct'), share: compIn ? one('comp_share_pct', false, COL.comp) : null, cbook: compIn ? one('comp_book', false, COL.comp) : null, t1c: compIn ? one('comp_tier1_pct', false, COL.comp) : null,
    };
  }, [main, alt, compIn, t0, meName, altName]);  // eslint-disable-line react-hooks/exhaustive-deps
  const card = (title: string, how: string, lines: Line[] | null | undefined, unit: string) => lines && <div className="lab-card">
    <Chart title={title} unit={unit} lines={lines} height={compact ? 180 : 210}/>{!compact && <p className="muted small">{how}</p>}</div>;
  const r = main;
  return <>
    {!r.step.ok && <p className="notice bad">The run breaks down {((r.step.breakdown_year ?? 0) - t0).toFixed(1)} years after the event: the model leaves its valid range.</p>}
    <ul className="lab-story">
      {[1, 5].map(y => <li key={y}><b>After {y} year{y > 1 ? 's' : ''}:</b> my mortgage book {fmtd(valueAt(r, 'mortgage_book', y), 1)}, deposits {fmtd(valueAt(r, 'deposits', y), 1)}, borrowed from other banks {fmtd(valueAt(r, 'interbank', y), 1)}, net interest income {fmtd(valueAt(r, 'nii', y), 2)} a year, Tier 1 {fmtd(valueAt(r, 'tier1_pct', y), 2)} pp, NSFR {fmtd(valueAt(r, 'nsfr_pct', y), 1)} pp, house price {fmtd(valueAt(r, 'price_index', y, true), 1)}%{compIn ? `; competitor: mortgage book ${fmtd(valueAt(r, 'comp_book', y), 1)}, market share ${fmtd(valueAt(r, 'comp_share_pct', y), 1)} pp` : ''}.</li>)}
    </ul>
    <div className={'lab-grid' + (compact ? ' compact' : '')}>
      {card('Client rates (change, pp)', 'How each desk sets its rates after the event. Dotted: the competitor.', charts.rates, 'pp')}
      {card('My mortgage book (change)', 'Movers take new mortgages at today\'s house value; a cheaper bank wins new and resetting loans.', charts.book, 'units')}
      {charts.cbook && card("Competitor's mortgage book (change)", 'The other side of the switching.', charts.cbook, 'units')}
      {card('My deposits (change)', 'Savers follow the gap to the best alternative, with a one-year lag.', charts.dep, 'units')}
      {card('Borrowed from other banks (change)', 'The funding gap is borrowed on the interbank market.', charts.ib, 'units')}
      {card('My net interest income (change, a year)', 'Rates × volumes.', charts.nii, 'units / year')}
      {card('My Tier 1 capital ratio (change, pp)', 'Equity builds up from income; risk-weighted assets follow the book and house prices.', charts.t1, 'pp')}
      {card('My NSFR (change, pp)', 'Stable funding (deposits, equity) over required stable funding (mortgages, firm loans).', charts.nsfr, 'pp')}
      {card('House price (change, %)', 'The rate households pay reaches the housing market, and so does credit supply.', charts.price, '%')}
      {charts.share && card("Competitor's share of the mortgage market (change, pp)", 'Share of the outstanding book.', charts.share, 'pp')}
      {charts.t1c && card("Competitor's Tier 1 (change, pp)", 'With its desk closed, it steers back to its Tier 1 target.', charts.t1c, 'pp')}
    </div>
  </>;
}
