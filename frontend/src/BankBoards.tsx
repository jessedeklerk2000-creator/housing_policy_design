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

/** ALM Desk (Menkveld 2025, eq. 3-4, 3-5, 3-8): two PI controllers (P stage + I stage each), then FTP ± spread/2. */
export function DeskBoard({ K, v, alm }: { K: { Kp_ftp: number; Ki_ftp: number; Kp_s: number; Ki_s: number; step_rm_pp?: number; step_rs_pp?: number; step_rf_pp?: number; step_year?: number }; v: Vals; alm: boolean }) {
  const st = (x?: number) => `${(x ?? 0) >= 0 ? '+' : ''}${n(x ?? 0)} pp`, from = `step from ${(1996.46 + (K.step_year ?? 3)).toFixed(1)}`;
  const pi = (y: number, name: string, kp: number, ki: number, err: string, out: string, outV: string, k: string) => <g key={k} opacity={alm ? 1 : .4}>
    <text className="bk-row" x={30} y={y - 236}>{name}</text>
    {W([[20, y], [70, y]], `${k}in`)}{port(24, y - 14, err, `${k}pin`)}{dot(70, y, `${k}j`)}
    {W([[70, y], [70, y - 90], [100, y - 90]], `${k}up`)}{W([[70, y], [70, y + 110], [100, y + 110]], `${k}dn`)}
    <g transform={`translate(-20 ${-90})`}>{stage(120, y, res(120, y, 150, 'R_in', '1', `${k}pr`), res(330, y - 110, 100, 'R_f = Kp', n(kp, 3), `${k}pf`), `${k}P`)}</g>
    <g transform={`translate(-20 ${110})`}>{stage(120, y, res(120, y, 150, 'R = 1/Ki', n(ki ? 1 / ki : 0, 1), `${k}ir`), cap(330, y - 110, 100, 'C', '1', `${k}ic`), `${k}I`)}</g>
    {W([[430, y - 90], [520, y - 90], [520, y - 24]], `${k}po`)}{W([[430, y + 110], [520, y + 110], [520, y + 24]], `${k}io`)}{sum(520, y, ['+', '+'], `${k}s`)}
    {W([[544, y], [560, y]], `${k}o`)}{el(560, y, 620, y, 'voltage', out === 'FTP' ? 'FTP₀' : 's₀', out === 'FTP' ? '2.60%' : '2.20%', `${k}v0`)}{W([[620, y], [640, y]], `${k}o2`)}{port(560, y + 78, `${out} ${outV}`, `${k}ol`)}
  </g>;
  return frame(1700, 1130, 'ALM Desk breadboard', <>
    {pi(260, 'Liquidity risk: PI → FTP', K.Kp_ftp, K.Ki_ftp, 'e₂ = NSFR target − NSFR', 'FTP', `${n(v.ftp)}%`, 'f')}
    {pi(680, 'Solvency risk: PI → spread', K.Kp_s, K.Ki_s, 'e₁ = Tier 1 target − Tier 1', 'spread', `${n(v.s)}%`, 's')}
    {/* the client rates by maturity (Jesse, 27 Nov 2026): FTP ± spread/2, then the move of the risk-free curve at the
        product's maturity, read at the interbank port (Treasury's FTP per maturity) */}
    {W([[640, 260], [760, 260], [760, 446]], 'a1')}{W([[640, 680], [760, 680], [760, 494]], 'a2')}{sum(760, 470, ['+', '+½'], 'rm')}
    {W([[700, 260], [700, 200], [870, 200], [870, 576]], 'b1')}{W([[700, 680], [700, 760], [870, 760], [870, 624]], 'b2')}{dot(700, 260, 'd1')}{dot(700, 680, 'd2')}
    {sum(870, 600, ['+', '−½'], 'rs')}
    {/* the risk-free curve from the interbank port enters at the bottom right (Treasury's FTP per maturity): its move at
        30 yr into u₁, β × its move at the short end into u₂, its move at 10 yr into u₃ */}
    {/* second stage (30 Nov 2026 layout): each rate + the curve's move at its maturity; then its step (Rate lab / CEO) as a
        series source; outputs at the right edge, labels clear of each other */}
    {W([[1250, 1000], [1250, 880], [1100, 880]], 'cv')}{port(1086, 870, 'Δ risk-free curve (interbank port)', 'cvl', 'end')}
    {W([[784, 470], [1076, 470]], 'u1a')}{sum(1100, 470, ['', ''], 'rm2')}{W([[1100, 880], [1100, 494]], 'c30')}{dot(1100, 880, 'j30')}{port(1108, 530, `Δr₃₀ ${n(v.d30)}`, 'c30l')}
    {W([[1124, 470], [1330, 470]], 'u1')}{el(1330, 470, 1400, 470, 'voltage', 'step₁', st(K.step_rm_pp), 'vs1')}{W([[1400, 470], [1680, 470]], 'u1b')}{port(1676, 452, `u₁ ${n(v.rm)}%`, 'u1l', 'end')}
    {W([[894, 600], [1126, 600]], 'u2a')}{sum(1150, 600, ['', ''], 'rs2')}{W([[1150, 880], [1150, 624]], 'csh')}{dot(1150, 880, 'jsh')}{port(1158, 660, `β·Δr₀ ${n(v.dsh == null ? null : 0.5 * v.dsh)}`, 'cshl')}
    {W([[1174, 600], [1330, 600]], 'u2')}{el(1330, 600, 1400, 600, 'voltage', 'step₂', st(K.step_rs_pp), 'vs2')}{W([[1400, 600], [1680, 600]], 'u2b')}{port(1676, 582, `u₂ ${n(v.rs)}%`, 'u2l', 'end')}
    {dot(810, 470, 'd3')}{W([[810, 470], [810, 730], [1176, 730]], 'u3a')}{sum(1200, 730, ['', ''], 'rf2')}{W([[1200, 880], [1200, 754]], 'c10')}{dot(1200, 880, 'j10')}{port(1208, 800, `Δr₁₀ + c`, 'c10l')}
    {W([[1224, 730], [1330, 730]], 'u3')}{el(1330, 730, 1400, 730, 'voltage', 'step₃', st(K.step_rf_pp), 'vs3')}{W([[1400, 730], [1680, 730]], 'u3b')}{port(1676, 712, `u₃ ${n(v.rf)}%`, 'u3l', 'end')}
    {port(30, 950, 'FTP = FTP₀ + PI(e₂)  ·  s = s₀ + PI(e₁)  ·  u₁ = FTP + s/2 + Δr₃₀ + step₁', 'law1')}
    {port(30, 985, 'u₂ = FTP − s/2 + β·Δr₀ + step₂  ·  u₃ = FTP + s/2 + Δr₁₀ + c + step₃', 'law2')}
    {port(30, 1030, alm ? 's = spread. β = 0.5, c = −0.49 pp (10-yr minus 30-yr point of the start curve).' : 'Open loop: the feedback is off (PI outputs 0), so FTP and spread stay at FTP₀ and s₀;', 'n1')}
    {port(30, 1062, alm ? 'Time in years (C = 1); each inverting stage is followed by a gain −1 stage (not drawn).' : 'the desk still adds the curve moves and the steps.', 'n2')}
    {port(30, 1094, `Steps: the CEO’s desired rates, ${from}.`, 'n3')}
  </>);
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
    {cell(560, 700, 'Equity', [['net interest', 'NII', true], ['losses', 'loss·uw·M', false], ['payout', 'pay₀·E/E₀', false]], 'Equity E', `E = ${n(v.eq, 2)}`, 'e')}
    {port(40, 610, `D* rises with the savings rate (${n(v.rs)}%)`, 'p1')}
    {port(560, 610, `Tier 1 capital ratio = E / risk-weighted assets = ${n(v.t1, 1)}%`, 'p2')}
    {port(560, 645, `NSFR = available / required stable funding = ${n(v.nsfr, 1)}%`, 'p3')}
  </>, 'τ·dD/dt = D* − D  ·  dE/dt = NII − losses − payout', 'NII = mortgage rate·loans + market rate·cash − savings rate·D − (market rate + premium)·deposits of other banks.');
}

// ---------- the competitor (27 Nov 2026, Jesse: an electrical engineer must be able to rebuild the netlist from these
// boards). Every term of its B-sources in bank_netlist.desk() is on the board with its value: time in years, so C = 1
// and an integrator R = 1/Ki. Rates in % (the netlist works in decimals: 1% = 0.01).
export type CompK = { desk: boolean; target: number; Kp: number; Ki: number; Kp_ftp?: number; Ki_ftp?: number; rm0: number; gap: number; rmStep: number; rsStep: number; rfStep?: number; stepYear: number };

/** Competitor's ALM Desk (2 Dec 2026: the same two loops as My Bank's, no floor): rmc = rm0 − gap + Δr30 + ΔFTP + step1 + s·(Kp·e₁ + Ki·∫e₁ dt),
 *  ΔFTP = s·PI(e₂) on its NSFR; rsc = rs + step2. */
export function CompDeskBoard({ K, v }: { K: CompK; v: Vals }) {
  const y = 330, on = K.desk, yr = (1996.46 + K.stepYear).toFixed(1), sg = (x: number) => `${x >= 0 ? '+' : ''}${n(x)} pp`;
  return frame(1300, 1240, 'Competitor ALM Desk breadboard', <>
    <text className="bk-row" x={30} y={50}>Solvency risk: PI on its Tier 1 → its mortgage rate u₁ᶜ · liquidity risk: PI on its NSFR → its FTP</text>
    {W([[20, y], [60, y]], 'in')}{port(20, 100, 'input e₁ (left) = Tier 1 target − Tier 1', 'pin')}{port(20, 126, `= ${n(K.target, 1)}% − ${n(v.t1)}% = ${n(v.e)} pp`, 'pinv')}
    {/* the feedback switch s (comp_desk): closed = closed loop; the loop acts from year 0 (u(t − T0)) */}
    <g key="sw"><line className="bb-part" x1={60} y1={y} x2={on ? 100 : 94} y2={on ? y : y - 24}/><circle className="bb-dot" cx={60} cy={y} r={5}/><circle className="bb-dot" cx={100} cy={y} r={5}/>
      <text className="bb-label" x={80} y={y - 34}>s</text></g>
    {W([[100, y], [130, y]], 'sw2')}{dot(130, y, 'j')}
    {W([[130, y], [130, y - 90], [160, y - 90]], 'up')}{W([[130, y], [130, y + 110], [160, y + 110]], 'dn')}
    <g transform="translate(40 -90)">{stage(120, y, res(120, y, 150, 'R_in', '1', 'pr'), res(330, y - 110, 100, 'R_f = Kp', n(K.Kp, 3), 'pf'), 'P')}</g>
    <g transform="translate(40 110)">{stage(120, y, res(120, y, 150, 'R = 1/Ki', n(K.Ki ? 1 / K.Ki : 0, 3), 'ir'), cap(330, y - 110, 100, 'C', '1', 'ic'), 'I')}</g>
    {W([[490, y - 90], [560, y - 90], [560, y - 24]], 'po')}{W([[490, y + 110], [560, y + 110], [560, y + 24]], 'io')}{sum(560, y, ['+', '+'], 's1')}
    {W([[584, y], [696, y]], 'pi')}{port(600, y + 40, `PI ${n(v.pi)}`, 'pil')}{sum(720, y, ['+', '+'], 's2')}
    {/* constant and step: voltage sources to ground into the second summing amplifier, from above */}
    {gnd(660, 90, 'v0g')}{el(660, 170, 660, 90, 'voltage', 'r₀ − gap', `${n(K.rm0)}% − ${n(K.gap)} pp`, 'v0')}{W([[660, 170], [660, 270], [706, 270], [706, 312]], 'v0w')}
    {gnd(1010, 90, 'vsg')}{el(1010, 170, 1010, 90, 'voltage', `step₁ from ${yr}`, sg(K.rmStep), 'vs')}{W([[1010, 170], [1010, 250], [734, 250], [734, 312]], 'vsw')}
    {/* the 30-year move of the risk-free curve, read at the interbank port, from below */}
    {W([[720, 560], [720, y + 24]], 'd30')}{port(712, 560, `Δr₃₀ ${n(v.d30)} pp (30-yr curve, interbank port)`, 'd30l', 'end')}
    {W([[744, y], [840, y]], 'mx')}
    {/* its Treasury's FTP loop (2 Dec 2026): PI on its NSFR, My Bank's rule with its own, 2.5x stronger gains; ΔFTP adds to u₁ᶜ */}
    {W([[744, y], [881, y]], 'mx2')}{sum(905, y, ['+', '+'], 's5')}{W([[905, 420], [905, y + 24]], 'ftpw')}
    <rect className="bb-part" x={820} y={420} width={170} height={110} rx={8} fill="#fffdf6"/><text className="bb-label" x={905} y={455}>PI · its FTP</text>
    <text className="bb-value" x={905} y={485}>Kp {n(K.Kp_ftp ?? 0.125, 3)} · Ki {n(K.Ki_ftp ?? 0.125, 3)}</text><text className="bb-value" x={905} y={512}>ΔFTP {n(v.dftp)} pp</text>
    {W([[750, 500], [820, 500]], 'e2w')}{port(750, 540, 'input e₂', 'e2l')}{port(750, 566, `${n(v.e2, 1)} pp`, 'e2v')}
    {W([[929, y], [1280, y]], 'u1')}{port(1276, y - 16, `u₁ᶜ ${n(v.u1)}%`, 'u1l', 'end')}
    <text className="bk-row" x={30} y={600}>Its savings rate u₂ᶜ: My Bank's savings rate + its own step (no controller)</text>
    {W([[20, 650], [896, 650]], 's2in')}{port(24, 636, `u₂ My Bank ${n(v.myRs)}%`, 's2l')}{sum(920, 650, ['+', '+'], 's3')}
    {gnd(920, 780, 'v2g')}{el(920, 780, 920, 700, 'voltage', `step₂ from ${yr}`, sg(K.rsStep), 'v2')}{W([[920, 700], [920, 674]], 'v2w')}
    {W([[944, 650], [1280, 650]], 'u2')}{port(1276, 636, `u₂ᶜ ${n(v.u2)}%`, 'u2l', 'end')}
    {/* u₃ᶜ, its firm-loan rate at the 10-year point: u₁ᶜ + c + (Δr₁₀ − Δr₃₀) + step₃ (netlist B§bk_rfc); the tap crosses u₂ (no dot: no contact) */}
    <text className="bk-row" x={30} y={820}>Its loan rate u₃ᶜ: u₁ᶜ priced at the 10-year point</text>
    {dot(1010, y, 'u3t')}{W([[1010, y], [1010, 856], [1076, 856], [1076, 862]], 'u3tap')}{sum(1100, 880, ['+', '+'], 's4')}
    {W([[640, 880], [1076, 880]], 'u3d')}{port(650, 866, `Δr₁₀ − Δr₃₀ ${n(v.d10 != null && v.d30 != null ? v.d10 - v.d30 : null)} pp (interbank port)`, 'u3dl')}
    {gnd(1060, 1010, 'cg')}{el(1060, 1010, 1060, 950, 'voltage', 'c', '−0.49 pp', 'vc', -150)}{W([[1060, 950], [1060, 920], [1090, 920], [1090, 902]], 'vcw')}
    {gnd(1150, 1010, 'v3g')}{el(1150, 1010, 1150, 950, 'voltage', `step₃ from ${yr}`, sg(K.rfStep ?? 0), 'v3')}{W([[1150, 950], [1150, 920], [1110, 920], [1110, 902]], 'v3w')}
    {W([[1124, 880], [1280, 880]], 'u3')}{port(1276, 866, `u₃ᶜ ${n(v.u3)}%`, 'u3l', 'end')}
    {port(30, 1060, `Switch s = ${on ? 1 : 0}: ${on ? 'closed loop (feedback on)' : 'open loop (feedback off)'}; the loop acts from year 0.`, 'n1')}
    {port(30, 1092, 'Same two loops as My Bank’s desk, sharper: Tier 1 target 8% (My Bank 13.7%), gains 5x (spread) and 2.5x (FTP). e₂ = NSFR target − NSFR.', 'n2')}
    {port(30, 1124, 'Time in years (C = 1); each inverting stage is followed by a gain −1 stage (not drawn).', 'n3')}
  </>, 'u₁ᶜ = r₀ − gap + Δr₃₀ + ΔFTP + step₁ + s·(Kp·e₁ + Ki·∫e₁ dt) · u₂ᶜ = u₂ + step₂ · u₃ᶜ = u₁ᶜ + c + Δr₁₀ − Δr₃₀ + step₃',
    'Netlist: B§bk_rmc (u₁ᶜ), B§bk_ftpc (FTP), B§bk_rsc (u₂ᶜ), B§bk_rfc (u₃ᶜ), bank_netlist.py');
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
