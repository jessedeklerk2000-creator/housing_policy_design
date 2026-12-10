// Policy test (10 Dec 2026, after the meeting with the bank's housing economist): scenario testing for someone who has
// never seen the model. Three questions in the left panel: what do you change (owner / rental subsidy, down / same / up),
// in which world, and how much. Every click runs at once: the test and a baseline in the same world with the subsidies
// unchanged (grey dashed on the cards). The full settings stay behind "All settings".
// Sizes (10 / 20 / 50%), the change year 2005 and the four worlds are Claude's choices (Jesse: 'look at it later').
import type { Probe } from './ModelMap';
import { readTrace } from './ModelMap';
import { FLAT, GROWTH, QUIET, W_SLIDE } from './Tour';
import type { Result, Scenario } from './types';

export type Dir = -1 | 0 | 1;
export type Pick = { owner: Dir; rental: Dir; world: WorldId; size: number };
export type WorldId = 'calm' | 'growth' | 'crisis' | 'covid';
export const CHANGE_YR = 2005;
export const SIZES = [10, 20, 50];
export const START_PICK: Pick = { owner: 1, rental: 0, world: 'calm', size: 20 };

// Flat baseline (Jesse, 10 Dec 2026: no historical match, economists want the effect of a change on its own): open loop,
// both subsidies constant at their 1996 level (owner 23, rental 4, also after 2023), interest held, constant income,
// no shocks. The price, rent and construction then stay flat until the change (checked: 114.43 from 1996 to 2025).
export const OWNER_LEVEL = 23;
const POLICY: Partial<Scenario> = { feedback: false, share_control: false, subsidy_path: 'step', subsidy_base: OWNER_LEVEL, subsidy_step: 0, subsidy_scale: 1, rental_subsidy: true, rental_flat: true, param_scale: {}, inflation_pct: 0, policy_change_yr: CHANGE_YR };
const CALM: Partial<Scenario> = { ...QUIET, ...FLAT, interest_path: 'flat' };
export const WORLDS: { id: WorldId; label: string; short: string; note: string; patch: Partial<Scenario> }[] = [
  { id: 'calm', label: 'Flat economy', short: 'nothing else moves', note: 'Constant income, rates and subsidies, no shocks: only your change moves the market.', patch: CALM },
  { id: 'growth', label: 'Growing economy', short: 'income +2% a year', note: 'Income grows 2% a year; no shocks.', patch: { ...CALM, ...GROWTH } },
  { id: 'crisis', label: 'Financial crisis', short: '2008-type', note: 'A 2008-type crisis on the flat economy: banks lend less from 2008, deepest around 2012.', patch: { ...CALM, ...W_SLIDE, bank: true, mortgage_scale: 0, crisis_mortgage_cut: 15 } },
  { id: 'covid', label: 'Covid', short: 'around 2021', note: 'The Covid shock around 2021 on the flat economy.', patch: { ...CALM, covid_scale: 1 } },
];

export function scenarios(defaults: Scenario, p: Pick): { base: Scenario; test: Scenario } {
  const w = WORLDS.find(x => x.id === p.world)!;
  const base = { ...defaults, ...w.patch, ...POLICY, owner_change_pct: 0, rental_change_pct: 0, name: `Baseline · ${w.label}` } as Scenario;
  return { base, test: { ...base, owner_change_pct: p.owner * p.size, rental_change_pct: p.rental * p.size, name: `${pickLabel(p)} · ${w.label}` } };
}
const word = (d: Dir, what: string) => d === 0 ? '' : `${what} subsidy ${d > 0 ? 'up' : 'down'}`;
export function pickLabel(p: Pick) {
  const parts = [word(p.owner, 'Owner'), word(p.rental, 'Rental')].filter(Boolean);
  return parts.length ? `${parts.join(', ')} ${p.size}%` : 'No change';
}

// the cards the test opens on the canvas: the two subsidies (what changed) and what the economist asked to see
export const TEST_PINS: Probe[] = [{ flow: 'owner_subsidy', q: 's' }, { flow: 'rental_subsidy', q: 's' }, { flow: 'y_price', q: 's' }, { flow: 'y_rent_cost', q: 's' }, { flow: 'y_build', q: 's' }];

const ROWS: { label: string; signal: string }[] = [
  { label: 'House price', signal: 'I(Construction_cost)' },
  { label: 'Rent per m²', signal: 'I(Net_housing_rent1)' },
  { label: 'Owner cost per m²', signal: 'I(Net_housing1)' },
  { label: 'New construction', signal: 'I(Construction)' },
];
const YEARS = [CHANGE_YR + 10, CHANGE_YR + 20];
function diffAt(test: Result, base: Result, signal: string, year: number) {
  const a = readTrace(test, signal), b = readTrace(base, signal); if (!a || !b) return null;
  const i = test.year.reduce((best, y, k) => Math.abs(y - year) < Math.abs(test.year[best] - year) ? k : best, 0);
  return b[i] ? 100 * (a[i] - b[i]) / Math.abs(b[i]) : null;
}


export function PolicyTest({ pick, setPick, busy, test, base, advanced }: { pick: Pick; setPick: (p: Pick) => void; busy: boolean; test: Result | null; base: Result | null; advanced: React.ReactNode }) {
  const set = (patch: Partial<Pick>) => setPick({ ...pick, ...patch });
  const fmt = (v: number | null) => v === null ? '–' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  return <div className="ptest">
    <p className="eyebrow">Test a policy</p>
    <h3>What do you want to change?</h3>
    {([['owner', 'Subsidy for home owners'], ['rental', 'Subsidy for renters']] as const).map(([k, title]) =>
      <div key={k} className={'ptest-pick ' + k}><span>{title}</span>
        <div className="ptest-chips" role="radiogroup" aria-label={title}>{([[-1, '▼ Down'], [0, 'Same'], [1, '▲ Up']] as const).map(([d, l]) =>
          <button key={d} role="radio" aria-checked={pick[k] === d} className={pick[k] === d ? 'on' : ''} disabled={busy} onClick={() => set({ [k]: d })}>{l}</button>)}</div></div>)}
    <h4>How much?</h4>
    <div className="ptest-chips">{SIZES.map(v => <button key={v} aria-pressed={pick.size === v} className={pick.size === v ? 'on' : ''} disabled={busy} onClick={() => set({ size: v })}>{v}%</button>)}</div>
    <p className="muted small">Of today's subsidy, from {CHANGE_YR} on. Before that, everything is flat.</p>
    <h4>In which world?</h4>
    <div className="ptest-worlds" role="radiogroup" aria-label="World">{WORLDS.map(w => <button key={w.id} role="radio" aria-checked={pick.world === w.id} className={pick.world === w.id ? 'on' : ''} disabled={busy} title={w.note} onClick={() => set({ world: w.id })}><strong>{w.label}</strong><small>{w.short}</small></button>)}</div>
    <h4>What happens? <small className="muted">difference from the same world without the change</small></h4>
    {test && base ? <table className="ptest-out"><thead><tr><th/>{YEARS.map(y => <th key={y}>after {y - CHANGE_YR} yr</th>)}</tr></thead>
      <tbody>{ROWS.map(r => <tr key={r.label}><td>{r.label}</td>{YEARS.map(y => { const v = diffAt(test, base, r.signal, y); return <td key={y} className={v === null || Math.abs(v) < 0.05 ? '' : v > 0 ? 'pos' : 'neg'}>{fmt(v)}</td>; })}</tr>)}</tbody></table>
      : <p className="muted small">{busy ? 'Running…' : 'Pick a square to run the test.'}</p>}
    <p className="muted small">The cards on the canvas show the test; grey dashed is the world without the change. ▶ plays it; click any line on the canvas to plot it too.</p>
    <p className="muted small">{WORLDS.find(w => w.id === pick.world)!.note}</p>
    <details className="ptest-adv"><summary>All settings (for modellers)</summary>{advanced}</details>
  </div>;
}
