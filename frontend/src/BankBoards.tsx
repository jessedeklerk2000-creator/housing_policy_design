// Breadboards of the "Bank controls" blocks (20 Nov 2026), shown when the ALM desk or Reporting block is opened on the
// model canvas. Both are B-sources in bank_netlist.py, drawn here as equivalent circuits in the breadboard symbols.
// Component values on the op-amp stages are normalised (Claude's choice), as on the PID breadboard of the main view.
import { BREADBOARD, Glyph, W, cap, gnd, res, stage } from './Schematic';

export type Vals = Record<string, number | null | undefined>;
const n = (v: number | null | undefined, d = 2) => v == null ? '–' : v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });

// ---------- small drawing helpers in the breadboard style
const el = (x1: number, y1: number, x2: number, y2: number, type: string, label: string, value: string, k: string, dx = 0, dy = 0) => {
  const len = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI, vert = Math.abs(y2 - y1) > Math.abs(x2 - x1);
  return <g key={k} className="element active"><g className="glyph" transform={`translate(${x1} ${y1}) rotate(${ang})`}><Glyph type={type} length={len}/></g>
    <text className="bk-el" x={(vert ? x1 + 34 : (x1 + x2) / 2) + dx} y={(vert ? (y1 + y2) / 2 - 6 : y1 - 32) + dy} textAnchor={vert ? 'start' : 'middle'}>{label}</text>
    <text className="bk-elv" x={(vert ? x1 + 34 : (x1 + x2) / 2) + dx} y={(vert ? (y1 + y2) / 2 + 20 : y1 + 44) + dy} textAnchor={vert ? 'start' : 'middle'}>{value}</text></g>;
};
const dot = (x: number, y: number, k: string) => <circle key={k} className="bb-dot" cx={x} cy={y} r={6}/>;
const sum = (x: number, y: number, signs: [string, string], k: string) => <g key={k}><circle className="sum-mark" cx={x} cy={y} r={24}/><text className="sign" x={x - 40} y={y - 26}>{signs[0]}</text><text className="sign" x={x - 40} y={y + 44}>{signs[1]}</text></g>;
const port = (x: number, y: number, t: string, k: string, anchor: 'start' | 'end' = 'start') => <text key={k} className="bk-port" x={x} y={y} textAnchor={anchor}>{t}</text>;
const frame = (w: number, h: number, label: string, children: React.ReactNode, law?: string, note?: string): React.ReactElement =>
  <svg className="circuit embedded bk-bb" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>{BREADBOARD}<rect x={0} y={0} width={w} height={h} fill="url(#breadboard)"/>{children}
    {law && <text className="bb-law" x={w / 2} y={h - 50}>{law}</text>}{note && <text className="bb-note" x={w / 2} y={h - 20}>{note}</text>}</svg>;

/** ALM Desk breadboards (11 Dec 2026, Jesse: 'make the lines line up'). One layout for both banks: the controller(s) on the
 * left (op-amp P and I stages; time in years, C = 1, R = 1/Ki), then each rate as ONE straight line of series sources from
 * the FTP rail to its output: u = FTP + ½ margin + curve move + department add-on. The loop closes on the canvas: the
 * comparator above the desk takes the target (ALCO) minus the measured value (ALM Reporting) and sends the error e in. */
type Src = [string, string];
type Loop = { title: string; input: string; Kp: number; Ki: number; vals: string };
type Row = { name: string; srcs: Src[]; out: string; from?: boolean };
const ROW_Y = [370, 520, 670], MY = 920;   // the three rate lines; the margin loop below them (Δ = move of the risk-free curve at that maturity) (terminals in BankBusView DESK_T)
function RateBoard({ title, ftp, ftpSrcs, margin, marginSrcs, rows, laws, notes, dim, ftpOut, marginOut }: { title: string; ftp: Loop | null; ftpSrcs: Src[]; margin: Loop | null; marginSrcs: Src[];
  rows: Row[]; laws: string[]; notes: string[]; dim: boolean; ftpOut: string; marginOut: string }) {
  const loop = (y: number, L: Loop, k: string, tx: number, ty: number) => <g key={k} opacity={dim ? .45 : 1}>
    <text className="bk-row" x={tx} y={ty}>{L.title}</text><text className="bk-port" x={tx} y={ty + 30}>{L.vals}</text>
    {W([[20, y], [70, y]], `${k}in`)}{port(24, y - 150, L.input, `${k}pin`)}{dot(70, y, `${k}j`)}
    {W([[70, y], [70, y - 90], [100, y - 90]], `${k}up`)}{W([[70, y], [70, y + 110], [100, y + 110]], `${k}dn`)}
    <g transform="translate(-20 -90)">{stage(120, y, res(120, y, 150, 'R_in', '1', `${k}pr`), res(330, y - 110, 100, 'R_f = Kp', n(L.Kp, 3), `${k}pf`), `${k}P`)}</g>
    <g transform="translate(-20 110)">{stage(120, y, res(120, y, 150, 'R = 1/Ki', n(L.Ki ? 1 / L.Ki : 0, 1), `${k}ir`), cap(330, y - 110, 100, 'C', '1', `${k}ic`), `${k}I`)}</g>
    {W([[430, y - 90], [520, y - 90], [520, y - 24]], `${k}po`)}{W([[430, y + 110], [520, y + 110], [520, y + 24]], `${k}io`)}{sum(520, y, ['+', '+'], `${k}s`)}
    {W([[544, y], [580, y]], `${k}o`)}</g>;
  // series sources on a horizontal line from x0, each 60 wide, 30 apart; returns the end x
  const chain = (y: number, x0: number, srcs: Src[], k: string, step: number) => { let x = x0; const out: React.ReactNode[] = [];
    srcs.forEach(([l, v], i) => { const a = x + (step - 60) / 2; out.push(W([[x, y], [a, y]], `${k}w${i}`)); out.push(el(a, y, a + 60, y, 'voltage', l, v, `${k}v${i}`)); out.push(W([[a + 60, y], [x + step, y]], `${k}x${i}`)); x += step; }); return { x, out }; };
  const f = chain(260, ftp ? 580 : 420, ftpSrcs, 'f', 140), m = chain(MY, margin ? 580 : 420, marginSrcs, 'm', 140);
  return frame(1700, 1350, title, <>
    {ftp ? loop(260, ftp, 'fl', 600, 90) : <text className="bk-row" x={30} y={60}>FTP: set by the ALCO (no feedback loop)</text>}
    {f.out}{W([[f.x, 260], [860, 260], [860, ROW_Y[2]]], 'rail')}{port(870, 240, ftpOut + ' (rail: into every rate)', 'ftpl')}{dot(860, ROW_Y[0], 'r1')}{dot(860, ROW_Y[1], 'r2')}
    {margin ? loop(MY, margin, 'ml', 30, MY - 330) : null}{m.out}{W([[m.x, MY], [m.x + 40, MY]], 'mend')}{port(m.x + 52, MY + 8, marginOut, 'msl')}
    {rows.map((r, i) => { const y = ROW_Y[i], x0 = r.from ? 880 : 860, c = chain(y, x0, r.srcs, `u${i}`, r.srcs.length > 3 ? 128 : 150);
      return <g key={`row${i}`}><text className="bk-row" x={884} y={y - 66}>{r.name}</text>{c.out}{W([[c.x, y], [1680, y]], `u${i}e`)}{port(1676, y - 16, r.out, `u${i}l`, 'end')}</g>; })}
    {laws.map((t, i) => port(30, 1170 + 34 * i, t, `law${i}`))}
    {notes.map((t, i) => port(30, 1170 + 34 * laws.length + 12 + 32 * i, t, `note${i}`))}
  </>);
}

type DeskK = { Kp_ftp: number; Ki_ftp: number; Kp_s: number; Ki_s: number; step_rm_pp?: number; step_rs_pp?: number; step_rf_pp?: number; step_year?: number;
  desk_nii?: number; Kp_nii?: number; Ki_nii?: number; alco_ftp_pp?: number; alco_s_pp?: number; alco_nii_pct?: number; Kh_t1?: number; Kh_nsfr?: number; t1_floor_pct?: number; nsfr_floor_pct?: number };
const pp = (x?: number | null) => x == null ? '–' : `${x >= 0 ? '+' : '−'}${n(Math.abs(x))} pp`;
const pc = (x?: number | null) => x == null ? '–' : `${n(x)}%`;
/** My Bank's ALM Desk: Tier 1 & NSFR (two PI loops) or net interest income (one PI loop on NII). */
export function DeskBoard({ K, v, alm }: { K: DeskK; v: Vals; alm: boolean }) {
  const nii = (K.desk_nii ?? 0) > 0, yr = `from year ${(K.step_year ?? 3).toFixed(1)}`, half = v.s == null ? null : v.s / 2;
  const prem0 = v.ftp0 == null ? null : v.ftp0 - 2.5;
  // the hard floors (switching / override control, 11 Dec 2026): what each override adds now (pp), and which regime acts
  const ovN = v.nsfrShort == null ? null : 100 * (K.Kh_nsfr ?? 2) * v.nsfrShort, ovT = v.t1Short == null ? null : 100 * (K.Kh_t1 ?? 10) * v.t1Short;
  const regime = (ovT ?? 0) > 1e-4 ? 'Tier 1 floor overrides' : 'NII steers', regF = (ovN ?? 0) > 1e-4 ? 'NSFR floor overrides' : 'ALCO sets it';
  const rows: Row[] = [
    { name: 'Mortgage rate', srcs: [['+½ margin s', pp(half)], ['Δ 30 yr', pp(v.d30)], ['Mortgage dept', pp(K.step_rm_pp)]], out: `u₁ ${pc(v.rm)}` },
    { name: 'Savings rate', srcs: [['−½ margin s', pp(half == null ? null : -half)], ['β · Δ 0 yr', pp(v.dsh == null ? null : 0.5 * v.dsh)], ['Savings dept', pp(K.step_rs_pp)]], out: `u₂ ${pc(v.rs)}` },
    { name: 'Loan rate (firms)', srcs: [['+½ margin s', pp(half)], ['Δ 10 yr + c', pp(v.d10 == null ? null : v.d10 + 0.95)], ['Lending dept', pp(K.step_rf_pp)]], out: `u₃ ${pc(v.rf)}` }];
  const common = [`ALCO choices and department add-ons: steps ${yr}, phased in over a quarter. c = +0.95 pp: the 10-yr point (−0.49) + the firm margin (+1.44).`,
    alm ? 'Closed loop: the error e comes from the comparator above the desk (target from the ALCO − value measured by ALM Reporting).' : 'Open loop: the switch above the desk is open, e = 0: the controllers output 0 and the rates are the sources only.'];
  return nii
    ? <RateBoard title="ALM Desk breadboard · steers on net interest income" dim={!alm} ftp={null} ftpSrcs={[['FTP₀', pc(v.ftp0)], ['ALCO change', pp(K.alco_ftp_pp)], ['NSFR floor', pp(ovN)]]} ftpOut={`FTP ${pc(v.ftp)} · ${regF}`}
      margin={{ title: 'Net interest income loop: PI → margin s', input: 'e = (NII target − NII) / NII₀', Kp: K.Kp_nii ?? 0.1, Ki: K.Ki_nii ?? 0.1,
        vals: `target ${n(v.nref, 3)} − measured ${n(v.nii, 3)} = ${n(v.nref != null && v.nii != null ? v.nref - v.nii : null, 3)} a year · now: ${regime} (floors: Tier 1 ${n(K.t1_floor_pct ?? 12, 0)}%, NSFR ${n(K.nsfr_floor_pct ?? 115, 0)}%)` }}
      marginSrcs={[['s₀', pc(v.s0)], ['ALCO change', pp(K.alco_s_pp)], ['Tier 1 floor', pp(ovT)]]} marginOut={`margin s ${pc(v.s)} → the ½ s sources in the rate lines`} rows={rows}
      laws={[`FTP = max(FTP₀ + ALCO change, 2.50%) + ${n(K.Kh_nsfr ?? 2, 0)} × NSFR shortfall  ·  s = s₀ + ALCO change + Kp·e + Ki·∫e dt + ${n(K.Kh_t1 ?? 10, 0)} × Tier 1 shortfall`,
        'Switching regime: above the floors NII steers alone; below a floor its override takes over and the NII integrator stops (anti-windup).', 'u₁ = FTP + ½s + Δ30 + mortgage add-on  ·  u₂ = FTP − ½s + β·Δ0 + savings add-on  ·  u₃ = FTP + ½s + Δ10 + c + lending add-on']}
      notes={[`FTP₀ ${pc(v.ftp0)} = risk-free 2.50% + the ALCO's start premium ${pp(prem0)}; s₀ ${pc(v.s0)}: the report's mortgage rate 3.70% and savings rate 1.62%. Gains: demo values.`, ...common]}/>
    : <RateBoard title="ALM Desk breadboard · steers on Tier 1 & NSFR" dim={!alm}
      ftp={{ title: 'Liquidity loop: PI → FTP', input: 'e₂ = NSFR target − NSFR', Kp: K.Kp_ftp, Ki: K.Ki_ftp, vals: `NSFR ${pc(v.nsfr)} · target ${pc(v.nsfrT)}` }}
      ftpSrcs={[['FTP₀', pc(v.ftp0)], ['ALCO change', pp(K.alco_ftp_pp)]]} ftpOut={`FTP ${pc(v.ftp)}`}
      margin={{ title: 'Solvency loop: PI → margin s', input: 'e₁ = Tier 1 target − Tier 1', Kp: K.Kp_s, Ki: K.Ki_s, vals: `Tier 1 ${pc(v.t1)} · target ${pc(v.t1T)}` }}
      marginSrcs={[['s₀', pc(v.s0)], ['ALCO change', pp(K.alco_s_pp)]]} marginOut={`margin s ${pc(v.s)} → the ½ s sources in the rate lines`} rows={rows}
      laws={['FTP = max(FTP₀ + ALCO premium change + Kp·e₂ + Ki·∫e₂ dt, 2.50%)  ·  s = s₀ + ALCO margin change + Kp·e₁ + Ki·∫e₁ dt', 'u₁ = FTP + ½s + Δ30 + mortgage add-on  ·  u₂ = FTP − ½s + β·Δ0 + savings add-on  ·  u₃ = FTP + ½s + Δ10 + c + lending add-on']}
      notes={[`FTP₀ ${pc(v.ftp0)}, s₀ ${pc(v.s0)}: the report's mortgage rate 3.70% and savings rate 1.62%.`, ...common]}/>;
}

/** Balance sheet of your bank: deposits and equity as capacitors, Tier 1 and loans/funding as read-outs. */
export function BalanceBoard({ v }: { v: Vals }) {
  const cell = (x0: number, w: number, title: string, srcs: [string, string, boolean][], c: string, cv: string, k: string) => <g key={k}>
    <text className="bk-row" x={x0} y={120}>{title}</text>
    {W([[x0, 200], [x0 + w, 200]], `${k}t`)}{W([[x0, 520], [x0 + w, 520]], `${k}b`)}{gnd(x0 + w / 2, 520, `${k}g`)}
    {srcs.map(([l, f, into], i) => el(x0 + 40 + i * 150, into ? 520 : 200, x0 + 40 + i * 150, into ? 200 : 520, 'bi', l, f, `${k}${i}`, -6))}
    {el(x0 + w - 40, 200, x0 + w - 40, 520, 'cap', c, cv, `${k}c`, -150)}</g>;
  return frame(1300, 760, 'Balance sheet breadboard', <>
    {cell(40, 420, 'Deposits', [['inflow', '(D* − D)/τ', true]], 'Deposits D', `D = ${n(v.dep, 1)}`, 'd')}
    {cell(560, 700, 'Equity', [['net interest', '(1−tax)(1−c/i)(NII+other)', true], ['losses', 'loss·uw·M + ℓ_f·L_f', false], ['payout', 'pay₀·E/E₀', false]], 'Equity E', `E = ${n(v.eq, 2)}`, 'e')}
    {port(40, 610, `D* rises with the savings rate (${n(v.rs)}%)`, 'p1')}
    {port(560, 610, `Tier 1 capital ratio = E / risk-weighted assets = ${n(v.t1, 1)}%`, 'p2')}
    {port(560, 645, `NSFR = available / required stable funding = ${n(v.nsfr, 1)}%`, 'p3')}
  </>, 'τ·dD/dt = D* − D  ·  dE/dt = (1 − tax)·((1 − cost/income)·(NII + other income) − losses) − payout', 'NII = u₁·M + u₃·L_f + 0.877·market rate·cash − u₂·D − (market rate + premium)·other funding  ·  ℓ_f = 0.30%: firm-loan loss, so all loans lose 20 bp (report)');
}

// ---------- the competitor (27 Nov 2026, Jesse: an electrical engineer must be able to rebuild the netlist from these
// boards). Every term of its B-sources in bank_netlist.desk() is on the board with its value: time in years, so C = 1
// and an integrator R = 1/Ki. Rates in % (the netlist works in decimals: 1% = 0.01).
export type CompK = { desk: boolean; nii?: boolean; target: number; Kp: number; Ki: number; Kp_ftp?: number; Ki_ftp?: number; Kp_nii?: number; Ki_nii?: number; rm0: number; gap: number; rmStep: number; rsStep: number; rfStep?: number; stepYear: number };

/** Competitor's ALM Desk (11 Dec 2026): the same layout as My Bank's. Tier 1 & NSFR: PI on its NSFR -> its FTP, PI on its
 *  Tier 1 -> straight onto its loan rates. NII: PI on its NII -> its margin s_c (loans + s_c/2, savings - s_c/2), FTP fixed.
 *  Its savings rate starts from My Bank's (netlist B§bk_rsc = u₂ + step₂ − s_c/2). */
export function CompDeskBoard({ K, v }: { K: CompK; v: Vals }) {
  const nii = !!K.nii, yr = `from year ${K.stepYear.toFixed(1)}`, s0h = v.s0 == null ? null : v.s0 / 2, pi = v.pi;
  const mg: Src = nii ? ['+½ margin s꜀', pp(v.sc == null ? null : v.sc / 2)] : ['+ PI on Tier 1', pp(pi)];
  const rows: Row[] = [
    { name: 'Its mortgage rate', srcs: [['+½ s₀', pp(s0h)], mg, ['− gap', pp(-K.gap)], ['Δ 30 yr', pp(v.d30)], ['Mortgage dept', pp(K.rmStep)]], out: `u₁ᶜ ${pc(v.u1)}` },
    { name: `Its savings rate: starts from My Bank's ${pc(v.myRs)}`, from: true, srcs: [...(nii ? [['−½ margin s꜀', pp(v.sc == null ? null : -v.sc / 2)] as Src] : []), ['Savings dept', pp(K.rsStep)]], out: `u₂ᶜ ${pc(v.u2)}` },
    { name: 'Its loan rate (firms)', srcs: [['+½ s₀', pp(s0h)], mg, ['− gap', pp(-K.gap)], ['Δ 10 yr + c', pp(v.d10 == null ? null : v.d10 + 0.95)], ['Lending dept', pp(K.rfStep ?? 0)]], out: `u₃ᶜ ${pc(v.u3)}` }];
  const notes = [`Steps ${yr}. c = +0.95 pp (10-yr point −0.49 + firm margin 1.44). Gains: demo values (Claude's choice).`,
    K.desk ? 'Closed loop: e comes from the comparator above its desk (its target − its measured value).' : 'Open loop: its switch is open, e = 0.'];
  return nii
    ? <RateBoard title="Competitor ALM Desk · steers on net interest income" dim={!K.desk} ftp={null} ftpSrcs={[['FTP₀', pc(v.ftp0)], ['NSFR floor', pp(v.nsfrShort == null ? null : 200 * v.nsfrShort)]]} ftpOut={`FTPᶜ ${pc(v.ftp)}`}
      margin={{ title: 'Its NII loop: PI → margin s꜀', input: 'e = (its NII target − its NII) / NII₀', Kp: K.Kp_nii ?? 0.1, Ki: K.Ki_nii ?? 0.1,
        vals: `target ${n(v.nref, 3)} − measured ${n(v.nii, 3)} a year · now: ${(v.t1Short ?? 0) > 1e-6 ? 'Tier 1 floor overrides' : 'NII steers'}` }} marginSrcs={[['Tier 1 floor', pp(v.t1Short == null ? null : 1000 * v.t1Short)]]} marginOut={`margin s꜀ ${pp(v.sc)} → the ½ s꜀ sources in the rate lines`} rows={rows}
      laws={['s꜀ = Kp·e + Ki·∫e dt + 10 × Tier 1 shortfall  ·  FTPᶜ = FTP₀ + 2 × NSFR shortfall (the same hard floors and gains as My Bank)', 'u₁ᶜ = FTPᶜ + ½s₀ + ½s꜀ − gap + Δ30 + step₁  ·  u₂ᶜ = u₂ + step₂ − ½s꜀  ·  u₃ᶜ = FTPᶜ + ½s₀ + ½s꜀ − gap + Δ10 + c + step₃']} notes={notes}/>
    : <RateBoard title="Competitor ALM Desk · steers on Tier 1 & NSFR" dim={!K.desk}
      ftp={{ title: 'Its liquidity loop: PI → FTPᶜ', input: 'e₂ = its NSFR target − its NSFR', Kp: K.Kp_ftp ?? 0.125, Ki: K.Ki_ftp ?? 0.125, vals: `e₂ ${n(v.e2, 1)} pp` }}
      ftpSrcs={[['FTP₀', pc(v.ftp0)]]} ftpOut={`FTPᶜ ${pc(v.ftp)}`}
      margin={{ title: 'Its solvency loop: PI → its loan rates', input: 'e₁ = its Tier 1 target − its Tier 1', Kp: K.Kp, Ki: K.Ki, vals: `Tier 1 ${pc(v.t1)} · target ${pc(K.target)}` }}
      marginSrcs={[]} marginOut={`PI ${pp(pi)} → the 'PI on Tier 1' sources in its loan rates`} rows={rows}
      laws={['u₁ᶜ = FTPᶜ + ½s₀ + PI − gap + Δ30 + step₁  ·  u₂ᶜ = u₂ + step₂  ·  u₃ᶜ = FTPᶜ + ½s₀ + PI − gap + Δ10 + c + step₃']} notes={notes}/>;
}

/** Competitor's Operations: its three stocks as capacitors charged by their behavioural current sources (bank_netlist.desk). */
export function CompOpsBoard({ v }: { v: Vals }) {
  const cell = (x0: number, w: number, title: string, srcs: [string, string, boolean][], c: string, cv: string, k: string) => <g key={k}>
    <text className="bk-row" x={x0} y={120}>{title}</text>
    {W([[x0, 200], [x0 + w, 200]], `${k}t`)}{W([[x0, 520], [x0 + w, 520]], `${k}b`)}{gnd(x0 + w / 2, 520, `${k}g`)}
    {srcs.map(([l, f, into], i) => el(x0 + 40 + i * 170, into ? 520 : 200, x0 + 40 + i * 170, into ? 200 : 520, 'current', l, f, `${k}${i}`, -6))}
    {el(x0 + w - 40, 200, x0 + w - 40, 520, 'cap', c, cv, `${k}c`)}</g>;
  return frame(2700, 860, 'Competitor Operations breadboard', <>
    {cell(40, 640, 'Mortgages Mᶜ', [['new lending', 'sᶜ·θ·V·ℓ·λᶜ', true], ['repayment', 'θ·Mᶜ + Mᶜ/T', false], ['switching at reset', '(sᶜ·D − Mᶜ)/T_fix', true]], 'C = 1', `Mᶜ = ${n(v.mc, 1)}`, 'm')}
    {cell(860, 460, 'Savings Dᶜ', [['inflow', '(Dep₀·η·Δr₂ᶜ − (Dᶜ − Dᶜ₀))/τ', true]], 'C = 1', `Dᶜ = ${n(v.depc, 1)}`, 'd')}
    {cell(2180, 400, 'Loans to firms Lfᶜ', [['new loans', 'sfᶜ·F₀·λᶜ·δ', true], ['repayment', 'Lfᶜ/T_firm', false]], 'C = 1', `Lfᶜ = ${n(v.lfc, 1)}`, 'f')}
    {cell(1480, 620, 'Equity Eᶜ', [['net interest', 'NIIᶜ', true], ['losses', 'loss·uw·Mᶜ', false], ['payout', 'payᶜ·Eᶜ/E₀', false]], 'C = 1', `Eᶜ = ${n(v.ec, 2)}`, 'e')}
    {port(40, 610, `sᶜ = 1/(1 + e^−(a₀ + β·100·(u₁ − u₁ᶜ))): its share of new and resetting loans (now ${n(v.sc, 1)}%); λᶜ: credit supply in the crisis; D = both banks' book; T_fix = 10 yr`, 'p1')}
    {port(40, 645, `Δr₂ᶜ = its savings-rate step (${n(v.step2)} pp); η = 0.054 per pp, τ = 1 yr, Dep₀ = 110`, 'p2')}
    {port(40, 680, `NIIᶜ = u₁ᶜ·Mᶜ + r_short·cashᶜ − u₂ᶜ·Dᶜ − r_IB·Wᶜ (− penalty on a funding gap)`, 'p3')}
    {port(40, 715, `Deposits of other banks Wᶜ = max(Wᶜ₀ + Mᶜ − Mᶜ₀ + Lfᶜ − Lfᶜ₀, 0)·(1 − cut·crisis) = ${n(v.wc, 1)} (read-out, no state)`, 'p4')}
    {port(40, 750, `cashᶜ = Dᶜ + Eᶜ + Wᶜ − Mᶜ − Lfᶜ = ${n(v.cashc, 2)}`, 'p5')}
    {port(40, 785, `sfᶜ = its share of new loans by the loan-rate gap u₃ − u₃ᶜ (now ${n(v.sf, 1)}%); F₀ = 37.5 a year (both banks); δ = demand, falls 10% per pp of the average firm-loan rate; T_firm = 1.33 yr`, 'p6')}
  </>, 'dMᶜ/dt = sᶜ·θ·V·ℓ·λᶜ − θ·Mᶜ − Mᶜ/T + (sᶜ·D − Mᶜ)/T_fix  ·  dLfᶜ/dt = sfᶜ·F₀·λᶜ·δ − Lfᶜ/T_firm  ·  τ·dDᶜ/dt = Dep₀·η·100·Δr₂ᶜ − (Dᶜ − Dᶜ₀)  ·  dEᶜ/dt = NIIᶜ − losses − payout',
    'Netlist B§Comp_flow, B§Comp_firm_flow, B§Comp_dep_flow, B§Comp_profit into B§bk_Mc, B§bk_Lfc, B§bk_Depc, B§bk_Ec (idt = capacitor, time in years).');
}

/** The securities market (9 Dec 2026, Jesse: 'in the multiport spirit: breadboard, flows, efforts'). Its seven netlist
 *  elements on two port pairs at the households' node N013, beside the savings port:
 *    securities bought: R§Securities_buy (the households' friction) -> port NSEC1 -> L§Securities -> C§Securities_held ->
 *    B§Securities_incentive (the expected return as an effort) -> return;
 *    securities return: B§Securities_return (yield x holdings) -> port NSECR -> R§Securities_income -> N013.
 *  net(name): the element's line as simulated (tooltip). Values at the canvas cursor. */
export function SecBoard({ v, net }: { v: Vals; net: (name: string) => string }) {
  const tip = (name: string, body: React.ReactNode, k: string) => <g key={k}><title>{net(name) || name}</title>{body}</g>;
  const ret = (pts: number[][], k: string) => <path key={k} className="bb-wire" style={{ opacity: 0.45 }} d={pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('')}/>;
  const yA = 170, yB = 650, xc = 720;   // the two flow rails; the market's column
  return frame(1300, 920, 'Securities market breadboard', <>
    <text className="bk-row" x={30} y={60}>Securities bought: households → market</text>
    {port(24, yA - 56, 'from Households (N013)', 'ta')}{W([[20, yA], [160, yA]], 'wa0')}
    {tip('R§Securities_buy', el(160, yA, 320, yA, 'res', 'R§Securities_buy', '15 (as R18)', 'ra'), 'tra')}
    {W([[320, yA], [440, yA]], 'wa1')}{dot(380, yA, 'pa')}{port(330, yA + 84, `port NSEC1 · e ${n(v.eBuy)}`, 'pal')}
    {tip('L§Securities', el(440, yA, 600, yA, 'ind', 'L§Securities', `1.9 · f ${n(v.iBuy)}/yr`, 'la'), 'tla')}
    {W([[600, yA], [xc, yA], [xc, yA + 40]], 'wa2')}
    {tip('C§Securities_held', el(xc, yA + 40, xc, yA + 170, 'cap', 'C§Securities_held', `holdings ${n(v.H)}`, 'ca'), 'tca')}
    {W([[xc, yA + 170], [xc, yA + 200]], 'wa3')}
    {tip('B§Securities_incentive', el(xc, yA + 200, xc, yA + 320, 'bv', 'B§Securities_incentive', `gap ${n(v.gap)} pp`, 'ba'), 'tba')}
    {ret([[xc, yA + 320], [xc, yA + 340], [60, yA + 340], [60, yA + 24], [20, yA + 24]], 'ra0')}{port(70, yA + 50, 'return', 'tar')}
    <text className="bk-row" x={30} y={yB - 100}>Securities return: market → households</text>
    {port(24, yB - 56, 'to Households (N013)', 'tb')}{W([[20, yB], [160, yB]], 'wb0')}
    {tip('R§Securities_income', el(320, yB, 160, yB, 'res', 'R§Securities_income', '3 (as R2)', 'rb'), 'trb')}
    {W([[320, yB], [xc, yB], [xc, yB + 30]], 'wb1')}{dot(380, yB, 'pb')}{port(330, yB + 84, `port NSECR · e ${n(v.eRet)} · f ${n(v.iRet, 3)}/yr`, 'pbl')}
    {tip('B§Securities_return', el(xc, yB + 150, xc, yB + 30, 'bi', 'B§Securities_return', `${n(100 * (v.yld ?? 0), 1)}% × holdings`, 'bb'), 'tbb')}
    {ret([[xc, yB + 150], [xc, yB + 180], [60, yB + 180], [60, yB + 24], [20, yB + 24]], 'rb0')}{port(70, yB + 50, 'return', 'tbr')}
    {port(1000, 150, 'Price index (start 100)', 'pi0')}{port(1000, 182, `${n(v.P, 1)}`, 'pi1')}
    {port(1000, 250, 'Capacitor voltage', 'pv0')}{port(1000, 282, `${n(v.vC)}`, 'pv1')}
    {port(1000, 350, 'Buys while the households\'', 'pi3')}{port(1000, 378, 'effort is above the', 'pi4')}{port(1000, 406, 'incentive; sells below.', 'pi5')}
  </>, 'f = (e_households − e_incentive − v_C) / R, smoothed by L', 'Demo values (Claude\'s choice): R, L as the savings port; C = 2 years / R; yield 4%; 14 per pp of return gap.');
}
