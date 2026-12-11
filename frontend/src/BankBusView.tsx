// Bank controls, bus view (25 Nov 2026): the same model as the control-loop view (the same agents, the same
// breadboards drawn by AgentCircuit, the same block styles), arranged around buses with the bank in the middle
// (Jesse and his supervisor). Every bus branch ends on the real terminal of its flow: the port and the return point
// from the netlist layout when the agent is open, the matching side of the tile when it is closed (as in the
// control-loop view). Top level: names only. Bank level 1: Operations, Accounting, ALCO, ALM Desk; level 2:
// the bank's breadboard (process), its financial statements (sensor), or the desk's op-amp breadboard. Numbers only in the accounts (Jesse).
// Bus structure after Q. Emanuels' DynaBI bus canvas: one bus per kind of exchange, two rails each (flow f, incentive
// u); here the rails carry each flow's port and return terminal. Values come from the same ngspice run.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ReactFlow, ReactFlowProvider, Controls, useReactFlow, type Node, type NodeProps } from '@xyflow/react';
import { ChartLine, ChevronLeft, ChevronRight, Minus, Pause, Play, Plus, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { api } from './api';
import { AtContext, readTrace } from './ModelMap';
import { AgentCircuit, ControllerCircuit, inputPath, type GainKey } from './Schematic';
import { BankStatements, KEY_INPUTS, LitAcctCtx, OriginCtx, StmtPlot } from './BankStatements';
import { CompDeskBoard, CompOpsBoard, SecBoard } from './BankBoards';
import { Vintages } from './PortfolioLab';
import { BANK_TOUR } from './BankTour';
import type { Flow, MapData, Result, Scenario, Selection } from './types';
import { money, useEuro } from './money';

type R = { x: number; y: number; w: number; h: number };
type P = [number, number];
type Open = Record<string, boolean>;
type Side = 'L' | 'R' | 'T' | 'B';
const LANE = 12, HEAD = 34, S = 0.5, TILE: P = [240, 140];
const NONE: Selection = { kind: 'none', id: '' };
// the statement boxes inside Accounting: ledger group and opened size
// (no equity statement since 26 Nov 2026, Jesse: retained profit goes straight into equity on the balance sheet)
const STMT: [string, string, string][] = [['inc', 'Income statement', 'income'], ['bal', 'Balance sheet', 'balance'], ['cf', 'Cash flow statement', 'cashflow'], ['key', 'Metrics', 'ratios']];
const STMT_OPEN: Record<string, P> = { cf: [380, HEAD + 330], inc: [380, HEAD + 330], bal: [620, HEAD + 300], key: [380, HEAD + 270] };
// One bus per conserved quantity (Jesse, 25 Nov 2026): a bus is a node, so it carries one good only and its flows sum
// to zero. A market with a good and a payment gets two buses side by side (k of n): brown = real goods, green = money.
type Bus = { id: string; label: string; color: string; a: string; b: string; flows: string[]; k?: number; n?: number };
// Feedback round 2 (A6, M. Mendel): no green or light blue in the bank view. Money a dark neutral (the moving dots show
// what flows), real goods brown, every signal one accent violet.
const REAL = '#a8660c', MONEY = '#3b3b46', SIG = '#5b3f8f', FB_OFF = '#b03a2e';  // FB_OFF: an open feedback loop
// Every bus its own colour (Jesse, 26 Nov 2026), Okabe-Ito based (distinct under colour-vision deficiency), darker for lines
const BUSES: Bus[] = [
  { id: 'houses', label: 'Houses (#)', color: '#a8660c', a: 'constructors', b: 'investors', flows: ['houses'], k: 0, n: 2 },
  { id: 'construction', label: 'Construction payments (€)', color: '#7a5a3a', a: 'constructors', b: 'investors', flows: ['construction_cost'], k: 1, n: 2 },
  // households outside the Housing Market (Jesse, 7 Dec 2026): real buses now, one per conserved quantity, side by side
  // for each market (the good one way, the payment the other)
  { id: 'services', label: 'Housing services (m²)', color: '#d55e00', a: 'investors', b: 'households', flows: ['rental_services', 'owner_services'], k: 0, n: 2 },
  { id: 'rent', label: 'Rent (€)', color: '#9b4f96', a: 'investors', b: 'households', flows: ['rent', 'imputed_rent'], k: 1, n: 2 },
  { id: 'goods', label: 'Goods (#)', color: '#6b7f1a', a: 'firms', b: 'households', flows: ['goods'], k: 0, n: 2 },
  { id: 'income', label: 'Consumption and income (€)', color: '#3a8fc4', a: 'firms', b: 'households', flows: ['consumption', 'income'], k: 1, n: 2 },
  { id: 'mortgage', label: 'Mortgages (€)', color: '#0072b2', a: 'investors', b: 'bank', flows: ['mortgages', 'mortgage_interest', 'prepayments'] },
  { id: 'deposit', label: 'Deposits (€)', color: '#009e73', a: 'households', b: 'bank', flows: ['savings', 'savings_interest'] },
  { id: 'firm', label: 'Loans (€)', color: '#c98500', a: 'firms', b: 'bank', flows: ['loans', 'loan_interest'] },
];
// the competitor's ALM Desk breadboard (BankBoards.CompDeskBoard): viewBox, width when open, terminals e in, u1, u2 out
const CDESK_VB: P = [1700, 1350], CDESK_W = 1150, CDESK_T = { e: [20, 920] as P, u1: [1680, 370] as P, u2: [1680, 520] as P, u3: [1680, 670] as P };   // 11 Dec 2026: same layout as My Bank's (BankBoards.RateBoard)
const STRAIGHT = { on: false };  // set per render: Ports view (terminal() aligns the closed bank's left ports)
const CPB4 = ['constructors', 'investors', 'households', 'firms'];  // the real economy: its own connections port to port
// the Housing Market holds only the housing investors and the constructors (Jesse, 7 Dec 2026); households and firms
// stand on their own beside it
const HM2 = ['constructors', 'investors'];
// the ALM Desk breadboard (BankBoards.DeskBoard): its viewBox and terminals, so e₁, e₂ end on the PI inputs and u₁, u₂
// leave from the rate outputs when the desk is open
const DESK_VB: P = [1700, 1350], DESK_W = 1150, DESK_T = { e2: [20, 260] as P, e1: [20, 920] as P, u1: [1680, 370] as P, u2: [1680, 520] as P, u3: [1680, 670] as P };   // 11 Dec 2026: BankBoards.RateBoard
// The rent each side sees (Jesse, 7 Dec 2026): households pay the rent net of the subsidy (L§Rent, L§Imputed_rent);
// the housing investors receive the gross rent (L§Gross_rent, L§Gross_imputed_rent). The difference is the subsidy.
const SIDE: Record<string, Record<string, [string, string]>> = {
  rent: { investors: ['I(Gross_rent)', 'Gross rent housing investors receive'], households: ['I(Rent)', 'Rent households pay (after the rental subsidy)'] },
  imputed_rent: { investors: ['I(Gross_imputed_rent)', 'Gross imputed rent housing investors receive'], households: ['I(Imputed_rent)', 'Imputed rent owners pay (after the owner-occupier subsidy)'] } };  // gross first (Jesse, 7 Dec 2026)
type Pick = { kind: 'flow' | 'ret' | 'bus' | 'd' | 'comp' | 'shock' | 'ibf' | 'ibe' | 'bflow' | 'cflow' | 'ce' | 'cap' | 'sec' | 'cbs' | 'gov'; id: string; at: P; who?: string };  // who: the agent whose side was clicked
// Port pairs of the bank copy that the thesis map does not have (9 Dec 2026): the securities market's two pairs on the
// households' node and the Government's income tax at the income port. Their efforts are node voltages of the run.
const gainName = (p: Record<string, number>) => Math.abs((p.gov_kp ?? 1.131) - 1.131) < 1e-6 && Math.abs((p.gov_ki ?? 0.666) - 0.666) < 1e-6 && Math.abs((p.gov_kd ?? 2.839) - 2.839) < 1e-6 ? 'H∞'
  : Math.abs((p.gov_kp ?? 0) - 8.18) < 1e-6 && Math.abs((p.gov_ki ?? 0) - 3.54) < 1e-6 && Math.abs((p.gov_kd ?? 0) - 4.72) < 1e-6 ? 'Ziegler–Nichols' : 'own';
const EXTRA_FLOWS: Flow[] = [
  { id: 'sec_buy', label: 'Securities bought', short: 'Securities bought', source: 'households', target: 'securities', signal: 'I(Bk_secbuy)', unit: 'model units / year', kind: 'money', chain: ['R§Securities_buy', 'L§Securities'], port: { node: 'NSEC1', ret: '0' }, description: 'Households buy securities: with the savings they take out of their deposits, and more or less as the market return beats the savings rate.' },
  { id: 'sec_return', label: 'Securities return', short: 'Securities return', source: 'securities', target: 'households', signal: 'I(Securities_income)', unit: 'model units / year', kind: 'money', chain: ['B§Securities_return', 'R§Securities_income'], port: { node: 'NSECR', ret: '0' }, description: 'The return on the extra holdings, paid to the households.' },
  { id: 'vat', label: 'VAT', short: 'VAT', source: 'households', target: 'government', signal: 'I(Vat)', unit: 'model units / year', kind: 'money', chain: ['B§VAT'], port: { node: 'N037', ret: '0' }, description: 'Taken at the consumption port, between the households and the firms.' },
  { id: 'income_tax', label: 'Income tax', short: 'Income tax', source: 'households', target: 'government', signal: 'I(Income_tax)', unit: 'model units / year', kind: 'money', chain: ['B§Income_tax'], port: { node: 'N041', ret: '0' }, description: 'Taken at the income port, between the firms and the households.' }];
// The banks' own side of a money flow (27 Nov 2026, Jesse: 'competitor raises the rate, people move their money there'):
// on the bank's branch of a line the bank's own flow from its statements (sign: + in the flow's direction), so money that
// leaves My Bank's savings and arrives at the competitor shows. The households' side keeps the netlist's flow.
const LED: Record<string, [string, number, string]> = { mortgages: ['lent_gross', 1, 'mortgages lent (gross: new loans + prepaid money lent again)'],  // gross since 7 Dec 2026: net lending next to prepayments counted them twice
  mortgage_interest: ['ii_mortgages', 1, 'mortgage interest received'],
  prepayments: ['prepay_total', 1, 'prepayments received (from savings, refinancing, movers)'],
  savings: ['savings_in', 1, 'savings paid in (the whole port flow)'] /* 9 Dec 2026: the port flow, not the net change of the deposits */, savings_interest: ['ie_savings', 1, 'savings interest paid'], loans: ['cf_firm_loans', -1, 'net new lending'], loan_interest: ['ii_firms', 1, 'loan interest received'] };
// The CEO's choices (Jesse, 30 Nov 2026): Bank.tsx's scenario values and setters, so a CEO panel on the canvas changes them
export type Ctl = { p: Record<string, number>; set: (k: string, v: number) => void; alm: boolean; setAlm: (v: boolean) => void; def: Record<string, number>; pending?: boolean; build?: () => void; setNow?: (k: string, v: number) => void; lawCmp?: boolean; setLawCmp?: (v: boolean) => void };  // setNow: canvas switches that run at once (not the CEO's choices)
// the historical shocks (Jesse, 30 Nov 2026: a switch in the CEO box, the shocks add noise to the signals)
const HIST = ['covid_scale', 'funding_cut', 'premium_pp', 'income_hist', 'hist_subsidy'];  // + the historical subsidy (Jesse, 30 Nov 2026)
export type CompInfo = { desk: boolean; target: number; Kp: number; Ki: number; gap: number; rmStep: number; rsStep: number; stepYear: number };

// The drawn bank elements and the netlist lines behind them. The capacitors are drawn for B-source integrators
// (start + idt(inflow)): the same behaviour as a capacitor charged by that current, the way the thesis netlist itself
// keeps its mortgage debt (B§Mortgage_Debt = idt(I(Mortgages)) + 100).
const NETLINE: Record<string, string[]> = { 'C§Deposits': ['B§bk_Dep'], 'C§Equity': ['B§bk_E'], 'C§Firm_loans': ['B§bk_Lf'], 'B§Tier_1': ['B§bk_t1', 'B§bk_rwa'],
  'B§Loans_funding': ['B§bk_nsfr', 'B§bk_asf', 'B§bk_rsf'], 'B§Mortgage_interest': ['B§Mortgage_interest', 'B§Rate_channel', 'B§bk_rpay'], 'B§Mortgage_rate_ALM': ['B§Mortgage_rate_ALM', 'B§bk_rate'],
  'B§Deposit_flow': ['B§Deposit_flow', 'B§bk_F', 'B§bk_sav_in', 'B§bk_sav_out'], 'B§Net_interest': ['B§Net_interest', 'B§bk_nii'], 'B2': ['B2'], 'B5': ['B5'] };
const INTEGRATOR = new Set(['C§Deposits', 'C§Equity', 'C§Firm_loans']);
export function withNetlist(m: MapData, text: string): MapData {
  if (!text) return m;
  const rows = text.split('\n'), line = (n: string) => rows.find(l => l.startsWith(n + ' '));
  // every agent (7 Dec 2026): the breadboards of the housing agents show the bank copy's values (model units), not the thesis's
  return { ...m, elements: m.elements.map(e => {
    const ls = (NETLINE[e.name] ?? [e.name]).map(line).filter((l): l is string => !!l);
    if (!ls.length) return e;
    if (e.agent !== 'bank' && e.name !== 'B§Credit_conditions') { const v = ls[0].split(/\s+/).slice(3).join(' ');
      return { ...e, value: v, role: 'Netlist, as simulated: ' + ls[0] }; }
    return { ...e, role: (INTEGRATOR.has(e.name) ? 'Drawn as a capacitor; in the netlist an integrator source (start + ∫ inflow dt), as the thesis netlist keeps its mortgage debt. ' : '') + 'Netlist, as simulated: ' + ls.join('   ·   ') }; }) };
}

type Geo = ReturnType<typeof geometry>;
type Inner = { bs: R; ops: R; tre: R; opsOpen: boolean; treOpen: boolean; circ: R | null; curve: R | null;
  t: null | { acc: R; sub: Record<string, R> | null; alco: R; sum: P; desk: R; accF: R; almF: R; port: R | null } };
// Treasury level 2 (Accounting with its statements, ALCO, Σ, ALM Desk), for My Bank (pre '') and the competitor (pre 'c:')
function treasuryLayout(tx: number, top: number, o: Open, sizes: Record<string, P>, pre: string, vb: P, dw: number) {
  // Accounting holds one box per statement, each closed until its + is clicked
  let acc: R = { x: tx + 44, y: top, w: 230, h: 110 }, sub: Record<string, R> | null = null;
  if (o[pre + 'acc']) {
    // sizes: dragged by the corner grip (Jesse); fit: measured content height (grows with an opened line)
    const sz = (k0: string): P => { const k = pre + k0; if (!o[k]) return [210, 72]; const base = sizes[k] ?? STMT_OPEN[k0], fit = sizes['fit:' + k]?.[1];
      return [base[0], fit ? Math.max(sizes[k] ? base[1] : 0, fit + HEAD + 16) : base[1]]; }, x0 = acc.x + 44, y0 = acc.y + HEAD + 70;  // left margin: the net-profit line into the cash flow statement runs there
    const inc: R = { x: x0, y: y0, w: sz('inc')[0], h: sz('inc')[1] };
    const bal: R = { x: x0 + Math.max(inc.w, sz('cf')[0]) + 120, y: y0, w: sz('bal')[0], h: sz('bal')[1] };  // clear of the widest box in the left column
    const key: R = { x: bal.x + bal.w + 170, y: y0, w: sz('key')[0], h: sz('key')[1] };
    const cf: R = { x: x0, y: inc.y + inc.h + 70, w: sz('cf')[0], h: sz('cf')[1] };  // cash flow statement under the income statement
    sub = { inc, cf, bal, key };
    acc = { ...acc, w: key.x + key.w + 30 - acc.x, h: Math.max(cf.y + cf.h, bal.y + bal.h, key.y + key.h) + 30 - acc.y };
  }
  // the mortgage portfolio (Jesse, 2 Dec 2026): its own box in Treasury, under Accounting (both banks since the competitor
  // has its own ladder, 2 Dec 2026); the ALM column starts right of it
  const accF0: R = { x: acc.x - 20, y: acc.y - 36, w: acc.w + 40, h: acc.h + 56 };
  const po = !!o[pre + 'port'], port: R = { x: acc.x, y: accF0.y + accF0.h + 60, w: po ? 420 : 260, h: po ? HEAD + (pre ? 520 : 690) : 110 };  // tall enough for every row: its plot cards float outside (4 Dec 2026)
  const c = Math.max(acc.x + acc.w, port ? port.x + port.w : 0) + 200, alco: R = alcoRect(c, top + 40, !!o[pre + 'alco'], pre ? 'comp' : 'me'), sum: P = [c + 115, alco.y + alco.h + 90];  // the ALCO opens into its choices (4 Dec 2026: the CEO's panel moved in)
  const desk: R = o[pre + 'desk'] ? { x: c, y: sum[1] + 80, w: dw, h: HEAD + 14 + (dw - 16) * vb[1] / vb[0] } : { x: c, y: sum[1] + 80, w: 230, h: 110 };
  const accF: R = { x: acc.x - 20, y: acc.y - 36, w: acc.w + 40, h: acc.h + 56 };
  const dr = Math.max(alco.x + alco.w, desk.x + desk.w), almF: R = { x: alco.x - 34, y: alco.y - HEAD - 24, w: dr + 34 - (alco.x - 34), h: desk.y + desk.h + 24 - (alco.y - HEAD - 24) };
  const low = port ? port.y + port.h : accF.y + accF.h;
  return { t: { acc, sub, alco, sum, desk, accF, almF, port }, right: Math.max(almF.x + almF.w, port ? port.x + port.w : 0) + 24, bottom: Math.max(low, almF.y + almF.h) + 30 };
}
function geometry(o: Open, map: MapData, sizes: Record<string, P> = {}, nii = false) {  // nii: My Bank's desk steers on NII (a short list, not the breadboard)
  const size = (id: string) => map.layouts[id].size as P;
  const box = (id: string): P => o[id] ? [size(id)[0] * S, size(id)[1] * S + HEAD] : TILE;
  const [cw, ch] = box('constructors'), [fw, fh] = box('firms'), [iw, ih] = box('investors'), [hw, hh] = box('households');
  const c1 = 220, w1 = Math.max(cw, fw), c2 = c1 + w1 + 500, w2 = Math.max(iw, hw);
  const HMC = 200, top = 300, row2 = top + (o.hm ? Math.max(ch, ih) + 50 : HMC) + 390;  // open: room under the frame
  const R: Record<string, R> = {
    constructors: { x: c1 + w1 - cw, y: top, w: cw, h: ch }, investors: { x: c2, y: top, w: iw, h: ih },
    firms: { x: c1 + w1 - fw, y: row2, w: fw, h: fh }, households: { x: c2, y: row2, w: hw, h: hh },
  };
  // the Housing Market (Jesse, 7 Dec 2026): only the housing investors and the constructors. Closed, one tile above the
  // households with the investors' connections to the bank and the households; open, a frame around the two agents.
  // Households and firms stand on their own under it.
  R.hm = o.hm ? { x: R.constructors.x - 50, y: top - 50 - HEAD, w: c2 + iw + 50 - (R.constructors.x - 50), h: Math.max(R.constructors.y + R.constructors.h, R.investors.y + R.investors.h) + 50 - (top - 50 - HEAD) }
    : { x: c2, y: top, w: 240, h: HMC };
  // the Government (M. Mendel, 26 Nov 2026): a top-level player above the Housing Market, outside its frame
  // (Jesse, 7 Dec 2026: no longer floating above the Housing Market) right under the households it pays, one short arrow up
  // open (9 Dec 2026, Jesse: 'the controller and the CBS inside the government'): CBS, the controller's breadboard, income tax
  // open (9 Dec 2026, Jesse: 'sub-agents in there, a tax administrator etc.'): four sub-agents in a row, each opens (+) on its
  // own: Statistics office (CBS, the sensor), Housing ministry (the price controller), Ministry of Finance (the account,
  // pays the subsidy), Tax administration (income tax). Positions relative to the Government; tops aligned.
  // (9 Dec 2026, later: no Ministry of Finance; the Tax administration collects the tax, keeps the account and pays the subsidy)
  const GSUB: [string, string, P][] = [['g:cbs', 'Statistics office (CBS)', [300, 170]], ['g:min', 'Housing ministry', [700, HEAD + 16 + 684 * 480 / 1100]], ['g:tax', 'Tax administration', [460, HEAD + 470]]];
  const GAP = [170, 150], govSub: Record<string, R & { label: string }> = {};
  let gx0 = 40; const gTop = HEAD + 100;
  GSUB.forEach(([k, label, big], i) => { const [w, h] = o[k] ? big : [260, 110]; govSub[k] = { x: gx0, y: gTop, w, h, label }; gx0 += w + (GAP[i] ?? 0); });
  const govW = o.gov ? gx0 + 40 : 220, govH = o.gov ? gTop + Math.max(...Object.values(govSub).map(r => r.h)) + 40 : 80;
  R.gov = { x: R.households.x + R.households.w / 2 - govW / 2, y: R.households.y + R.households.h + 250, w: govW, h: govH };
  // the Securities market (9 Dec 2026, Jesse's MacroNetwork): beside the Government, under the households who invest
  // the Financial market (9 Dec 2026, Jesse: 'the securities market belongs in the financial sector, now called financial
  // market; also an empty bond market'): open, the Securities market (opens into its breadboard) and the Bond market
  const secT: P = o['f:sec'] ? [660, HEAD + 16 + 644 * 920 / 1300] : [240, 110];
  const fmSub: Record<'sec' | 'bond', R> = { sec: { x: 40, y: HEAD + 60, w: secT[0], h: secT[1] }, bond: { x: 40 + secT[0] + 60, y: HEAD + 60, w: 240, h: 110 } };
  R.sec = { x: 0, y: R.gov.y, w: o.sec ? fmSub.bond.x + 240 + 40 : 240, h: o.sec ? HEAD + 60 + Math.max(secT[1], 110) + 40 : 80 };   // left of the Government: the buses to the bank run on the right
  // the bank: closed tile, or level 1/2 with Accounting (bank breadboard + statements), ALCO, Σ and ALM Desk
  // their x first (from the households and the firms' loan lines), so the bank and the competitor stand right of them and
  // their loan lines never cross the bottom row (9 Dec 2026)
  { const firmsR = o.firms ? R.firms.x + R.firms.w : R.firms.x + 170, hc = R.households.x + R.households.w / 2, sx = Math.max(40, firmsR + 60, hc - R.gov.w / 2 - 80 - R.sec.w);
    R.sec.x = sx; R.gov.x = Math.max(hc - R.gov.w / 2, sx + R.sec.w + 80); }
  const econR = Math.max(R.hm.x + R.hm.w, R.households.x + R.households.w, R.firms.x + R.firms.w, R.gov.x + R.gov.w - 180);   // - 180: the mortgage and deposit lines end above the row
  const bx = econR + 560, by = top;  // room for the mortgage and deposit buses with their meters (Jesse: less overlap)
  const IN = 170;  // top of the bank's content: room for the CEO header and the division boxes
  const [bw0, bh0] = size('bank'), cs = 0.9, circ: P = [bw0 * cs, bh0 * cs];
  let inner: null | Inner = null;
  if (o.bank) {
    // Two divisions under the CEO (M. Mendel; Jesse 26 Nov 2026: both are boxes one level down): Banking Operations (COO)
    // opens into Operations (the bank's breadboard); Treasury (treasurer) opens into Accounting, ALCO, Σ and the ALM Desk.
    const L1 = by + 90, opsOpen = !!o.bops, treOpen = !!o.tre;
    let bs: R, ops: R;
    if (opsOpen) {
      // open, Banking Operations shows the bank's breadboard itself (Jesse, 27 Nov 2026: no second "Operations" box)
      ops = { x: bx + 20, y: L1, w: circ[0] + 20, h: HEAD + 30 + circ[1] + 20 }; bs = ops;
    } else { ops = { x: bx + 20, y: L1, w: 260, h: 240 }; bs = ops; }
    const tx = ops.x + ops.w + 160;
    let tre: R, t: Inner['t'] = null;
    if (treOpen) {
      const L = treasuryLayout(tx, by + IN, o, sizes, '', DESK_VB, DESK_W);   // 11 Dec 2026: the NII desk is a breadboard too
      tre = { x: tx, y: L1, w: L.right - tx, h: L.bottom - L1 }; t = L.t;
    } else tre = { x: tx, y: L1, w: 260, h: 240 };
    // a closed Banking Operations reaches below Accounting, so Operations' lines into Treasury and the rates u back run straight
    if (!opsOpen && t) ops.h = Math.max(240, t.accF.y + t.accF.h + 100 - L1);
    // no CEO block any more (Jesse, 4 Dec 2026, after the bank's ALM meeting: the ALCO sets the targets and client rates)
    // My Bank's rates by maturity (Jesse, 30 Nov 2026: inside the My Bank box), right of Treasury
    const curve: R | null = o.curve ? { x: tre.x + tre.w + 60, y: L1, w: 320, h: 240 } : null;
    inner = { bs, ops, tre, opsOpen, treOpen, t, curve, circ: opsOpen ? { x: bs.x + 10, y: bs.y + HEAD + 30, w: circ[0], h: circ[1] } : null };
    R.bank = { x: bx, y: by, w: (curve ? curve.x + curve.w : tre.x + tre.w) + 40 - bx, h: Math.max(ops.y + ops.h, tre.y + tre.h, curve ? curve.y + curve.h + 70 : 0) + (treOpen ? 110 : 40) - by };
  } else R.bank = { x: bx, y: by, w: o.curve ? 340 : 240, h: Math.max(260, R.households.y + R.households.h + 30 - by, o.curve ? HEAD + 300 : 0) };  // down to the households: straight lines
  // the competitor bank (Jesse, 26 Nov 2026): My Bank's twin, under it and above the firm-credit bus
  // (shifted right of My Bank's firm-credit ports, so those lines pass beside it)
  // open (Jesse: 'I still want the accounting in the competitor bank'): its income statement and metrics on the left,
  // its balance sheet on the right
  // open (27 Nov 2026, Jesse: 'the same as My Bank'): Banking Operations and Treasury (Accounting, ALCO, Σ, ALM Desk),
  // laid out by the same treasuryLayout, its keys prefixed 'c:'
  const cx = R.bank.x + 150, cy = R.bank.y + R.bank.h + 70;
  let cin: null | { ops: R; tre: R; t: Inner['t']; curve: R | null } = null;
  if (o.comp) {
    const L1 = cy + 90, ops: R = o['c:bops'] ? { x: cx + 20, y: L1, w: 1240, h: HEAD + 30 + 1220 * 860 / 2700 + 20 } : { x: cx + 20, y: L1, w: 260, h: 240 }, tx = ops.x + ops.w + 160;
    let tre: R = { x: tx, y: L1, w: 260, h: 240 }, t: Inner['t'] = null;
    if (o['c:tre']) { const L = treasuryLayout(tx, cy + IN, o, sizes, 'c:', CDESK_VB, CDESK_W); tre = { x: tx, y: L1, w: L.right - tx, h: L.bottom - L1 }; t = L.t; }
    if (t) ops.h = Math.max(ops.h, t.accF.y + t.accF.h + 100 - L1);
    const curve: R | null = o['c:curve'] ? { x: tre.x + tre.w + 60, y: L1, w: 320, h: 240 } : null;
    cin = { ops, tre, t, curve };
    R.comp = { x: cx, y: cy, w: (curve ? curve.x + curve.w : tre.x + tre.w) + 40 - cx, h: Math.max(ops.y + ops.h, tre.y + tre.h, curve ? curve.y + curve.h + 70 : 0) + (t ? 110 : 40) - cy };
  } else R.comp = { x: cx, y: cy, w: o['c:curve'] ? 340 : 200, h: o['c:curve'] ? 300 : 260 };
  // the Government and the securities market below the Loans line (9 Dec 2026): nothing else lives there, so only that
  // line is crossed, never the banks' lines; the securities market left of the Government, both clear of x = 0
  // above the Loans line (9 Dec 2026, later), under the households: below the competitor, where the mortgage and deposit
  // lines end, and right of the firms' loan lines; the Loans line moves down under them
  const row = R.households.y + R.households.h + 190;   // closer under the households (Jesse, 9 Dec 2026); the Loans line follows
  R.sec = { ...R.sec, y: row }; R.gov = { ...R.gov, y: row };
  return { R, inner, c2, w2, circ, cs, cin, econR, govSub, fmSub };
}

// The terminal (port p, return q) of a flow on an agent, in canvas units
function terminal(map: MapData, g: Geo, o: Open, agent: string, flow: string): { p: P; q: P; side: Side } {
  const l = map.layouts[agent], [w, h] = l.size as P, r = g.R[agent];
  const sideOf = ([x, y]: number[]): Side => x === 0 ? 'L' : x === w ? 'R' : y === 0 ? 'T' : 'B';
  const side = sideOf(l.ports[flow]);
  if (agent === 'bank') {
    // the bank's ports on the bank's own edge; aligned with its breadboard's terminals when the Bank circuit is open
    const c = g.inner?.circ;
    if (c) { const k = g.cs, P0 = l.ports[flow], Q0 = l.returns[flow];
      return side === 'L' ? { p: [r.x, c.y + P0[1] * k], q: [r.x, c.y + Q0[1] * k], side } : { p: [c.x + P0[0] * k, r.y + r.h], q: [c.x + Q0[0] * k, r.y + r.h], side }; }
    // Ports view, closed bank: a left port sits at the height of its counterpart's terminal, so the line runs straight
    // (only while the bank is closed: open, its ports land on the Bank circuit)
    if (side === 'L' && !g.inner && STRAIGHT.on) { const bus = BUSES.find(b => b.flows.includes(flow))!, t = terminal(map, g, o, bus.a, flow);
      if (t.p[1] > r.y + HEAD && t.q[1] < r.y + r.h - 10) return { p: [r.x, t.p[1]], q: [r.x, t.q[1]], side }; }
    const acc = g.inner?.bs, same = Object.keys(l.ports).filter(f => sideOf(l.ports[f]) === side).sort((a, b) => l.ports[a][side === 'L' ? 1 : 0] - l.ports[b][side === 'L' ? 1 : 0]), i = same.indexOf(flow);
    if (side === 'L') { const y0 = acc ? acc.y + 60 : r.y + 80, dy = acc ? (acc.h - 100) / same.length : (r.h - 120) / same.length, y = y0 + i * dy; return { p: [r.x, y], q: [r.x, y + LANE], side }; }
    const x0 = acc ? acc.x + 40 : r.x + 50, x = x0 + (STRAIGHT.on && !acc ? same.length - 1 - i : i) * 60;  // Ports view: mirrored, so the firm-credit pairs nest instead of cross
    return { p: [x, r.y + r.h], q: [x + LANE, r.y + r.h], side };
  }
  if (HM2.includes(agent) && !o.hm) {
    // closed Housing Market: the investors' outside ports spread along the tile's right (bank) and bottom (households) edges
    const r2 = g.R.hm, sd = side === 'B' ? 'B' : 'R', list = Object.keys(l.ports).filter(f => (sideOf(l.ports[f]) === 'B' ? 'B' : 'R') === sd && sideOf(l.ports[f]) !== 'L')
      .sort((a, b) => l.ports[a][sd === 'B' ? 0 : 1] - l.ports[b][sd === 'B' ? 0 : 1]), t = (list.indexOf(flow) + 1) / (list.length + 1);
    if (side === 'B') { const x = r2.x + r2.w * t; return { p: [x, r2.y + r2.h], q: [x + 10, r2.y + r2.h], side }; }
    const y = r2.y + HEAD + (r2.h - HEAD) * t; return { p: [r2.x + r2.w, y], q: [r2.x + r2.w, y + 10], side: 'R' };
  }
  if (o[agent]) {
    const P0 = l.ports[flow], Q0 = l.returns[flow], top = r.y + HEAD;
    return { p: [r.x + P0[0] * S, top + P0[1] * S], q: [r.x + Q0[0] * S, top + Q0[1] * S], side };
  }
  // closed tile: the ports spread evenly along the same side as in the drawing (as evenPort in the control-loop view)
  const vertical = side === 'L' || side === 'R', k = vertical ? 1 : 0;
  const same = Object.keys(l.ports).filter(f => sideOf(l.ports[f]) === side).sort((a, b) => l.ports[a][k] - l.ports[b][k]);
  const t = (same.indexOf(flow) + 1) / (same.length + 1), sign = Math.sign(l.returns[flow][k] - l.ports[flow][k]) || 1;
  const hy = r.y + HEAD + (r.h - HEAD) * t, wx = r.x + r.w * t;
  const p: P = side === 'L' ? [r.x, hy] : side === 'R' ? [r.x + r.w, hy] : side === 'T' ? [wx, r.y] : [wx, r.y + r.h];
  return { p, q: vertical ? [p[0], p[1] + 10 * sign] : [p[0] + 10 * sign, p[1]], side };
}

// (info: a content line under the title; not drawn since 26 Nov 2026, Jesse: no text in the boxes)
// The mortgage portfolio at the cursor (2 Dec 2026): the vintages from the netlist's ladder and the book's value, duration
// and convexity (snapshot, bank_ledger.ev_risk). The coupled valuation with its frequency response is in the side panel.
function PortBody({ result, at, comp }: { result: Result; at: number; comp?: boolean }) {
  const N = 10, tau = (result as Result & { portfolio_tau?: number[] }).portfolio_tau ?? Array.from({ length: N }, (_, i) => N - i - 0.5);
  const tr = (k: string) => readTrace(result, k)?.[at] ?? null;
  const x = comp ? 'c' : '', B = Array.from({ length: N }, (_, i) => tr(`Port:b${x}${i + 1}`) ?? 0), c = Array.from({ length: N }, (_, i) => tr(`Port:cp${x}${i + 1}`) ?? 0);
  const P = comp ? 'LedgerC:' : 'Ledger:', L = (k: string) => tr(P + k), rn = (comp ? tr('Ledger:new_rate') : L('new_rate')) ?? 0;
  const fx = (v: number | null, d: number) => v == null ? '–' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(d);
  // every row plots its series over time when clicked (4 Dec 2026, Jesse: 'time plots of all the values in the portfolio');
  // one number per row; [label, value, series, unit, second series shown with it]
  type Row = [string, string, string, string, string?, Row[]?];
  // the prepayments bundled (4 Dec 2026, Jesse): the total, unfolded (▸) into its three sources
  const PREPAID: Row = ['Prepaid, a year (total)', fx(L('prepay_total'), 2), P + 'prepay_total', 'model units / year', undefined, [
    ['from savings', fx(L('prepay_sav'), 2), P + 'prepay_sav', 'model units / year'],
    ['by customers refinancing (a lower rate elsewhere or a new loan)', fx(L('prepay_refi'), 2), P + 'prepay_refi', 'model units / year'],
    ['by movers who do not take their loan along', fx(L('prepay_move'), 2), P + 'prepay_move', 'model units / year']]];
  const rows: Row[] = comp ? [
    ['Book (balance owed)', fx(L('mortgages'), 1), P + 'mortgages', 'model units'],
    ['Average coupon of the book', `${fx(L('coupon'), 2)}%`, P + 'coupon', '%', P + 'rate'],
    ['Its rate for new loans', `${fx(L('rate'), 2)}%`, P + 'rate', '%'],
    PREPAID,
    ['Ported by movers (stays in the book), a year', fx(L('ported'), 2), P + 'ported', 'model units / year'],
    ['Moving rate (housing market)', `${fx(L('moving_rate'), 2)}% a year`, P + 'moving_rate', '%'],
    ['Switching in at the reset, a year', fx(L('switch_in'), 2), P + 'switch_in', 'model units / year']] : [
    ['Book (balance owed)', fx(L('mortgages'), 1), P + 'mortgages', 'model units'],
    ['Economic value (worth today)', fx(L('ev'), 1), P + 'ev', 'model units', P + 'mortgages'],
    ['Economic value − book', `${(L('ev_gain') ?? 0) >= 0 ? '+' : ''}${fx(L('ev_gain'), 2)}`, P + 'ev_gain', 'model units'],
    ['Average coupon of the book', `${fx(L('coupon'), 2)}%`, P + 'coupon', '%', P + 'new_rate'],
    ['Rate for new loans', `${fx(rn, 2)}%`, P + 'new_rate', '%'],
    ['Duration', `${fx(L('duration'), 2)} years`, P + 'duration', 'years'],
    ['Convexity', `${fx(L('convexity'), 1)} years²`, P + 'convexity', 'years²', P + 'convexity_fixed'],
    PREPAID,
    ['Ported by movers (stays in the book), a year', fx(L('ported'), 2), P + 'ported', 'model units / year'],
    ['Moving rate (housing market)', `${fx(L('moving_rate'), 2)}% a year`, P + 'moving_rate', '%'],
    ['Carry: income change a year from this year’s prepayments (+ gain, − loss)', fx(L('prepay_carry'), 3), P + 'prepay_carry', 'model units / year²']];
  // one scale for the whole run (this bank's largest vintage balance), so a bar's height means the same at every cursor
  const ymax = useMemo(() => Math.max(1e-9, ...Array.from({ length: N }, (_, i) => readTrace(result, `Port:b${x}${i + 1}`) ?? []).flat().map(v => v ?? 0)), [result, x]);
  const [open, setOpen] = useState<Set<string>>(new Set()), [drag, setDrag] = useState<Record<string, [number, number]>>({}), [ex, setEx] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setOpen(o => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const NAMES: Record<string, [string, string]> = { ev: ['Economic value', 'Book'], coupon: ['Average coupon', 'New loans'], convexity: ['Customers refinance', 'If they could not (grey)'] };
  // a row's plot card floats next to the box and can be dragged anywhere on the canvas by its header, as the statement plots
  const startDrag = (k: string) => (ev: React.PointerEvent<HTMLDivElement>) => { ev.stopPropagation(); ev.preventDefault();
    const el = ev.currentTarget, card = el.parentElement!, z = card.getBoundingClientRect().width / card.offsetWidth || 1, x0 = ev.clientX, y0 = ev.clientY, d0 = drag[k] ?? [0, 0];
    el.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => setDrag(o => ({ ...o, [k]: [d0[0] + (e.clientX - x0) / z, d0[1] + (e.clientY - y0) / z] }));
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); };
  return <div className="port-body">
    <Vintages B={B} c={c} tau={tau} rnew={rn} ymax={ymax}/>
    <div className="port-table">{rows.flatMap(r => [r, ...(r[5] && ex.has(r[2]) ? r[5].map(c => [...c, undefined, undefined, true] as unknown as Row) : [])]).map(row => { const [a, b, k, u, k2, sub] = row, child = (row as unknown[])[6] === true, on = open.has(k), key = k.split(':')[1];
      return <div key={k} className={'port-line' + (on ? ' on' : '') + (child ? ' child' : '')}>
        <div className="port-row" role="button" onClick={e => { e.stopPropagation(); toggle(k); }} title="Click to plot over time"><span>{sub ? <button className="port-ex" aria-expanded={ex.has(k)} aria-label={`${ex.has(k) ? 'Fold' : 'Unfold'} ${a}`} onClick={e => { e.stopPropagation(); setEx(o => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; }); }}>{ex.has(k) ? '▾' : '▸'}</button> : null}{a}</span><span>{b} <span className="port-fold">{on ? '−' : '+'}</span></span></div>
        {on && <div className="stmt-plot-card port-card nodrag nopan" style={drag[k] ? { transform: `translate(${drag[k][0]}px, ${drag[k][1]}px)` } : undefined} onClick={e => e.stopPropagation()}>
          <div className="stmt-plot-head" onPointerDown={startDrag(k)}><b>{a}</b><button aria-label={`Close plot ${a}`} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); toggle(k); }}>×</button></div>
          <StmtPlot y={readTrace(result, k) ?? []} at={at} years={result.year} unit={u} label={a} y2={k2 ? readTrace(result, k2) ?? undefined : undefined} names={NAMES[key] ?? undefined} raw/></div>}
      </div>; })}</div>
    <p className="muted small">{comp ? 'Snapshot at the cursor; click a row to plot it over time (drag a plot by its header). Its customers can switch bank only when their fixed rate ends (the reset).' : 'Snapshot at the cursor; click a row to plot it over time (drag a plot by its header). Side panel: valued with the housing market, with the frequency response.'}</p>
  </div>;
}

function Block({ r, label, tone, open, toggle, children, z, info, extra }: { r: R; label: string; tone: string; open?: boolean; toggle?: () => void; children?: ReactNode; z?: number; info?: ReactNode; extra?: ReactNode }) {
  return <div className={`map-node ${tone}${open ? ' open bus-open-block' : ''}`} style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, zIndex: z ?? 2 }}>
    <div className="block-head"><strong>{label}</strong>{extra}{toggle && <button className="toggle nodrag" aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`} onClick={e => { e.stopPropagation(); toggle(); }}>{open ? <Minus size={13}/> : <Plus size={13}/>}</button>}</div>
    {children}
  </div>;
}

// A statement box body that reports its content height, so the box grows or shrinks with opened lines (Jesse)
// Feedback round 2 (A1): the height follows opened and closed lines only, never a value. Value cells have a fixed width
// (style.css), and while Play runs the measured height is frozen (Inner drops 'fit:' updates).
function FitBody({ k, onH, style, children }: { k: string; onH: (k: string, h: number) => void; style: React.CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('.stmt-block') as HTMLElement | null; if (!el) return;  // the statement itself, not its stretched wrapper
    const report = () => onH(k, el.offsetHeight + 12); report();
    const ro = new ResizeObserver(report); ro.observe(el); return () => ro.disconnect();
  }, [k, onH]);
  return <div ref={ref} className="bus-stmt-body nowheel" style={style}>{children}</div>;
}

// A3 (M. Mendel, as in DynaBI): dots run along every wire. Speed proportional to |flow| at the cursor (each flow scaled
// by its largest value over the run), direction by its sign, none at zero. One requestAnimationFrame loop moves SVG
// circles through refs: no React state, so the dots never change the layout (A1).
// The time cursor reaches the diagram through this context, not through the node's data: a new node object on every
// Play tick made React Flow hide the node until it was measured again, so the mouse cursor flickered between the
// arrow and the canvas's hand (Jesse, 26 Nov 2026).
const Tick = createContext<{ at: number; playing: boolean }>({ at: 0, playing: false });
type DotPath = { key: string; pts: number[][]; v: number; color: string };
const DOT_GAP = 34, DOT_SPEED = 70;  // px between dots, px per second at the largest flow of the run
function DotLayer({ W, H, paths, playing }: { W: number; H: number; paths: DotPath[]; playing: boolean }) {
  const run = useRef(playing); run.current = playing;
  const ref = useRef<SVGGElement>(null), live = useRef<{ p: DotPath; cum: number[]; n: number }[]>([]), phase = useRef(new Map<string, number>());
  live.current = paths.map(p => { const cum = [0]; for (let i = 1; i < p.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(p.pts[i][0] - p.pts[i - 1][0], p.pts[i][1] - p.pts[i - 1][1]));
    return { p, cum, n: Math.max(1, Math.floor(cum[cum.length - 1] / DOT_GAP)) }; });
  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const cs = ref.current?.children; let ci = 0;
      if (cs) for (const { p, cum, n } of live.current) {
        const L = cum[cum.length - 1] || 1, ph = ((phase.current.get(p.key) ?? 0) + p.v * DOT_SPEED * dt) % DOT_GAP; phase.current.set(p.key, ph);
        const off = !run.current || Math.abs(p.v) < 0.01;  // dots only while Play runs (Jesse)
        for (let j = 0; j < n; j++, ci++) {
          const c = cs[ci] as SVGCircleElement | undefined; if (!c) continue;
          if (off) { c.setAttribute('opacity', '0'); continue; }
          let d = (j * DOT_GAP + ph) % L; if (d < 0) d += L;
          let k = 1; while (k < cum.length - 1 && cum[k] < d) k++;
          const a = p.pts[k - 1], b = p.pts[k], t = (d - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1);
          c.setAttribute('cx', String(a[0] + (b[0] - a[0]) * t)); c.setAttribute('cy', String(a[1] + (b[1] - a[1]) * t)); c.setAttribute('opacity', '1');
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, []);
  return <svg width={W} height={H} className="bus-wires bus-dots" aria-hidden="true"><g ref={ref}>
    {live.current.flatMap(({ p, n }) => Array.from({ length: n }, (_, j) => <circle key={p.key + ':' + j} r={2.8} fill={p.color} stroke="#fff" strokeWidth={0.8} opacity={0}/>))}
  </g></svg>;
}

// ---- Supervisory Outlier Test (26 Nov 2026): six regulatory rate shocks on My Bank's balance sheet (backend housing/sot.py)
type SotRow = { sizes: string; scenario: string; name: string; d_eve_pct_t1: number; eve_outlier: boolean; d_nii_pct_t1?: number; nii_outlier?: boolean };
type SotPaths = { price: number[]; cpr: number[]; deposits: number[]; client_rate: number[]; mortgage_rate: number[] };
type SotTime = { nii_cum: number[]; nii_q: number[]; below5: number; worst_q: number; worst_when: number; driver: string };
export type SotReport = { margins: string; rows: SotRow[]; t_quarters: number[]; time: Record<string, SotTime>; maturities: number[]; curves: Record<string, number[]>; t_years: number[]; paths: Record<string, SotPaths>; rules: string };
const SOT_SC = ['parallel_up', 'parallel_down', 'steepener', 'flattener', 'short_up', 'short_down'];
const SOT_EU = 'EU RTS 2024/856', SOT_RED = '#c0392b';
const SOT_COL: Record<string, string> = { parallel_up: '#0072B2', parallel_down: '#D55E00', steepener: '#009E73', flattener: '#CC79A7', short_up: '#56B4E9', short_down: '#E69F00' };  // Okabe-Ito, as the thesis figures
function SotCard({ r, rep, sel, pick }: { r: R; rep: SotReport; sel: string; pick: (s: string) => void }) {
  const eu = (sc: string) => rep.rows.find(x => x.sizes === SOT_EU && x.scenario === sc)!, bc = (sc: string) => rep.rows.find(x => x.sizes !== SOT_EU && x.scenario === sc)!;
  const vals = rep.rows.map(x => x.d_eve_pct_t1), lo = Math.min(-20, ...vals) - 3, hi = Math.max(5, ...vals) + 3;
  const W = r.w - 20, H = 170, L = 34, sy = (v: number) => 8 + (hi - v) / (hi - lo) * (H - 40), gw = (W - L) / 6;
  const mini = (k: keyof SotPaths, label: string) => { const b = rep.paths.base[k], s2 = rep.paths[sel]?.[k] ?? b, all = [...b, ...s2], mn = Math.min(...all), mx = Math.max(...all), pad = (mx - mn) * 0.1 || 1;
    const w = (W - 10) / 2, h = 64, px = (i: number) => 4 + i / (b.length - 1) * (w - 8), py = (v: number) => 4 + (mx + pad - v) / (mx - mn + 2 * pad) * (h - 18);
    const pl = (a: number[]) => a.map((v, i) => `${px(i)},${py(v)}`).join(' ');
    return <div key={k} className="sot-mini"><small>{label}</small><svg width={w} height={h}><polyline points={pl(b)} fill="none" stroke="#8a94a6" strokeWidth={1.5}/><polyline points={pl(s2)} fill="none" stroke={SOT_RED} strokeWidth={1.8}/>
      <text x={w - 4} y={h - 3} textAnchor="end" className="mini-tick">15 yr</text><text x={4} y={h - 3} className="mini-tick">0</text></svg></div>; };
  const s = eu(sel);
  return <div className="sot-card nodrag nowheel" style={{ left: r.x, top: r.y, width: r.w }} onClick={e => e.stopPropagation()}>
    <div className="sot-head"><b>Supervisory Outlier Test · My Bank</b><small>EU 2024/856 · margins {rep.margins} · ALM desk off</small></div>
    <svg width={W} height={H} role="img" aria-label="Change in economic value of equity per scenario">
      {[-15, 0].map(v => <g key={v}><line x1={L} x2={W} y1={sy(v)} y2={sy(v)} stroke={v ? SOT_RED : '#8a94a6'} strokeDasharray={v ? '4 3' : undefined}/>{v ? <text x={W} y={sy(v) - 3} textAnchor="end" className="mini-tick" fill={SOT_RED}>outlier: −15% of Tier 1</text> : null}</g>)}
      {[lo, hi].map(v => <text key={v} x={L - 4} y={sy(v) + 3} textAnchor="end" className="mini-tick">{v.toFixed(0)}%</text>)}
      {SOT_SC.map((sc, i) => { const a = eu(sc).d_eve_pct_t1, b = bc(sc).d_eve_pct_t1, x = L + i * gw + gw * 0.15, bw = gw * 0.32, on = sc === sel;
        const bar = (v: number, xx: number, op: number) => <rect x={xx} y={Math.min(sy(0), sy(v))} width={bw} height={Math.abs(sy(v) - sy(0)) || 1} fill={v < -15 ? SOT_RED : '#4f7cac'} opacity={op}/>;
        return <g key={sc} style={{ cursor: 'pointer' }} onClick={() => pick(sc)}><title>{`${eu(sc).name}: ΔEVE ${a.toFixed(1)}% (EU sizes), ${b.toFixed(1)}% (BCBS 2024 sizes) of Tier 1`}</title>
          <rect x={L + i * gw} y={0} width={gw} height={H - 26} fill={on ? '#eef3f9' : 'transparent'}/>
          {bar(a, x, on ? 1 : 0.75)}{bar(b, x + bw + 2, on ? 0.55 : 0.35)}
          <text x={L + i * gw + gw / 2} y={H - 12} textAnchor="middle" className="mini-tick" fontWeight={on ? 700 : 400}>{eu(sc).name.replace('Parallel ', 'Par. ')}</text></g>; })}
    </svg>
    <div className="sot-legend"><i style={{ background: '#4f7cac' }}/>EU sizes (200/250/100 bp) <i style={{ background: '#4f7cac', opacity: 0.45 }}/>BCBS 2024 sizes (225/350/200 bp) <i style={{ background: SOT_RED }}/>outlier</div>
    <div className="sot-sel"><b>{s.name}</b>: ΔEVE <b className={s.eve_outlier ? 'bad' : ''}>{s.d_eve_pct_t1.toFixed(1)}%</b> of Tier 1
      {s.d_nii_pct_t1 !== undefined && <> · ΔNII (1 yr) <b className={s.nii_outlier ? 'bad' : ''}>{s.d_nii_pct_t1.toFixed(1)}%</b> (outlier below −5%)</>}</div>
    {/* over time (supplementary): the cumulative change in net interest income, six scenarios, -5% line */}
    {(() => { const tq = rep.t_quarters, all = SOT_SC.flatMap(sc => rep.time[sc].nii_cum), lo2 = Math.min(-8, ...all) - 1, hi2 = Math.max(5, ...all) + 1, H2 = 130;
      const px = (t: number) => L + t / 5 * (W - L - 6), py = (v: number) => 6 + (hi2 - v) / (hi2 - lo2) * (H2 - 24);
      const tsel = rep.time[sel];
      return <div className="sot-time"><small>Over time (supplementary): cumulative ΔNII, % of Tier 1, constant balance sheet</small>
        <svg width={W} height={H2} role="img" aria-label="Cumulative change in net interest income over five years">
          <line x1={L} x2={W} y1={py(0)} y2={py(0)} stroke="#8a94a6"/><line x1={L} x2={W} y1={py(-5)} y2={py(-5)} stroke={SOT_RED} strokeDasharray="4 3"/>
          <text x={W} y={py(-5) - 3} textAnchor="end" className="mini-tick" fill={SOT_RED}>−5%</text>
          {[lo2, hi2].map(v => <text key={v} x={L - 4} y={py(v) + 3} textAnchor="end" className="mini-tick">{v.toFixed(0)}%</text>)}
          {[0, 1, 2, 3, 4, 5].map(t => <text key={t} x={px(t)} y={H2 - 4} textAnchor="middle" className="mini-tick">{t} yr</text>)}
          {SOT_SC.map(sc => <polyline key={sc} points={[[0, 0], ...tq.map((t, i) => [t, rep.time[sc].nii_cum[i]])].map(([t, v]) => `${px(t)},${py(v)}`).join(' ')}
            fill="none" stroke={SOT_COL[sc]} strokeWidth={sc === sel ? 2.6 : 1.2} opacity={sc === sel ? 1 : 0.55} style={{ cursor: 'pointer' }} onClick={() => pick(sc)}><title>{eu(sc).name}</title></polyline>)}
        </svg>
        <small>{s.name}: worst quarter {tsel.worst_q.toFixed(1)}% of Tier 1 in year {tsel.worst_when.toFixed(2)} (driver: {tsel.driver.replace('_', ' ')}){tsel.below5 > 0 ? `; cumulative below −5% for ${tsel.below5.toFixed(1)} of 5 years` : ''}.</small></div>; })()}
    <div className="sot-minis">{mini('price', 'House price index')}{mini('cpr', 'Prepayment rate (% a year)')}{mini('deposits', 'Savings deposits')}{mini('client_rate', 'Savings rate (%)')}</div>
    <small className="sot-note">Grey: no shock; red: {s.name}. Behaviour from the multiport model: prepayment (movers, refinancing, house prices), savings rate and volume. {rep.rules}</small>
  </div>;
}

// B2: the market's yield curve at the cursor (rate against maturity), with the bank's own rates: savings at the short
// end, mortgages against the 10-year point (static curve: a parallel shift with r_mkt; term premia from the ECB AAA curve)
function YieldCurve({ r, result, at, shock }: { r: R; result: Result; at: number; shock?: { m: number[]; dz: number[]; name: string; after: boolean } }) {
  const MAT = [0, 2, 5, 10, 20, 30], v = (k: string) => readTrace(result, k)?.[at] ?? null, pts = MAT.map(T => [T, v('Yield:' + T)] as [number, number | null]);
  // SOT shock: the regulatory shift dz(maturity) on top of the market curve (0-10 years shown)
  // the curve itself carries the shock once the cursor is past the shock year (a full netlist run); dashed: without it
  const dzAt = (T: number) => { if (!shock) return 0; const m = shock.m; let k = 1; while (k < m.length - 1 && m[k] < T) k++; return shock.dz[k - 1] + (shock.dz[k] - shock.dz[k - 1]) * (T - m[k - 1]) / (m[k] - m[k - 1]); };
  const sh = shock?.after ? pts.filter(p => p[1] != null).map(p => [p[0], p[1]! - dzAt(Math.max(p[0], 0.25))] as [number, number]) : [];
  const rm = v('I(Bk_rm)'), rs = v('I(Bk_rs)'), ys = [...pts.map(p => p[1]), rm, rs, ...sh.map(p => p[1])].filter((x): x is number => x != null);
  if (!ys.length) return null;
  // a fixed axis (Jesse): shifts, shocks and the bank's rates show against the same scale
  const lo = Math.min(-2, Math.floor(Math.min(...ys))), hi = Math.max(6, Math.ceil(Math.max(...ys))), W = r.w - 16, H = r.h - 76, L = 34, Bm = 22;
  const sx = (T: number) => L + T / 30 * (W - L - 14), sy = (y: number) => 6 + (hi - y) / (hi - lo) * (H - 6 - Bm);
  const curve = pts.filter(p => p[1] != null).map(p => `${sx(p[0])},${sy(p[1]!)}`).join(' ');
  return <div className="bus-yield" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
    <b>Yield curve</b> <small>at year {result.year[at].toFixed(1)}</small>
    <svg width={W} height={H} role="img" aria-label="Yield curve at the cursor">
      {[lo, (lo + hi) / 2, hi].map(y => <g key={y}><line x1={L} x2={W - 8} y1={sy(y)} y2={sy(y)} stroke="#e4e2ea"/><text x={L - 4} y={sy(y) + 3} textAnchor="end" className="mini-tick">{y.toFixed(1)}%</text></g>)}
      {[0, 5, 10, 20, 30].map(T => <text key={T} x={sx(T)} y={H - 6} textAnchor="middle" className="mini-tick">{T === 0 ? 'short' : T + ' yr'}</text>)}
      <polyline points={curve} fill="none" stroke="#7a7396" strokeWidth={2}/>
      {sh.length > 0 && <polyline points={sh.map(p => `${sx(p[0])},${sy(p[1])}`).join(' ')} fill="none" stroke="#9aa3b2" strokeWidth={1.5} strokeDasharray="5 3"/>}
      {shock && <text x={W - 10} y={14} textAnchor="end" className="mini-tick" fill={SOT_RED}>{shock.after ? shock.name + ' (dashed: no shock)' : shock.name + ': from year ' + (result.year[0] + 3).toFixed(0)}</text>}
      {pts.map(p => p[1] != null && <circle key={p[0]} cx={sx(p[0])} cy={sy(p[1])} r={3.5} fill="#7a7396"/>)}
    </svg>
    <small>Market: r<sub>mkt</sub> + term premium, ECB euro-area AAA curve, 2004–2026 average (2 yr +0.08, 5 yr +0.44, 10 yr +1.02, 20 yr +1.46, 30 yr +1.51 pp).</small>
  </div>;
}

// My Bank's own yield curve (Jesse, 26 Nov 2026): its three controlled rates by maturity, u2 savings (overnight), u3 firm
// loans (10 years), u1 mortgages (30 years), against the market curve (faint) on the same fixed axis; after a rate shock
// the bank's curve just before the shock is dashed.
// The ALCO's panel (Jesse, 30 Nov 2026 as the CEO's panel; 4 Dec 2026 moved into the ALCO after the bank's ALM meeting: the
// asset-liability committee sets the balance-sheet targets and the client rates, the ALM desk executes). Risk appetite
// (targets the desk steers to), the desired client rates (steps on top of what the desk sets) and the ALM desk itself
// (feedback, gains; for My Bank also what the desk steers on: Tier 1 & NSFR targets, or net interest income with Tier 1 and
// NSFR as floors). Every choice acts from the decision year; the run follows. Closed a small box, open the choices.
const ALCO_H = { me: 760, comp: 490 }, ALCO_W = 380;
const alcoRect = (x: number, y: number, open: boolean, who: 'me' | 'comp'): R => open ? { x, y, w: ALCO_W, h: ALCO_H[who] } : { x, y, w: 230, h: 90 };
const ALCO_KEYS: Record<'me' | 'comp', string[]> = { me: ['ceo_t1_pp', 'ceo_nsfr_pp', 'alco_nii_pct', 'alco_ftp_pp', 'alco_s_pp', 'step_rm_pp', 'step_rs_pp', 'step_rf_pp'], comp: ['ceo_c_t1_pp', 'comp_rm_pp', 'comp_rs_pp', 'comp_rf_pp'] };
function AlcoBody({ who, ctl, result }: { who: 'me' | 'comp'; ctl: Ctl; result: Result }) {
  const { p, set } = ctl, me = who === 'me', yr = (result.year[0] + (p.step_year ?? 3)).toFixed(1), nii = me && (p.desk_nii ?? 0) > 0;
  const tr0 = (k: string) => readTrace(result, k)?.[0] ?? null, f2 = (x: number | null, d = 2) => x == null ? '–' : x.toFixed(d);
  const sg = (x: number, d = 2) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`;
  const FOCUS = new Set(['comp_rm_pp']);  // the tour points at these rows (30 Nov 2026)
  const num = (label: string, k: string, step: number, lo: number, hi: number, show: (v: number) => string, hint?: string) => <div className={'ceo-row' + (FOCUS.has(k) ? ' tour-focus' : '')} title={hint}>
    <span>{label}</span><button className="ghost small" aria-label={`${label} lower`} onClick={() => set(k, Math.max(lo, +((p[k] ?? 0) - step).toFixed(4)))}><Minus size={12}/></button>
    <output>{show(p[k] ?? 0)}</output><button className="ghost small" aria-label={`${label} higher`} onClick={() => set(k, Math.min(hi, +((p[k] ?? 0) + step).toFixed(4)))}><Plus size={12}/></button></div>;
  const gain = (label: string, k: string) => <div className="ceo-row"><span>{label}</span>
    <button className="ghost small" aria-label={`${label} weaker`} onClick={() => set(k, +((p[k] ?? 0) / 1.2).toPrecision(4))}><Minus size={12}/></button><output>{f2(p[k] ?? 0, 3)}</output>
    <button className="ghost small" aria-label={`${label} stronger`} onClick={() => set(k, +((p[k] ?? 0) * 1.2 || 0.01).toPrecision(4))}><Plus size={12}/></button></div>;
  const loop = me ? ctl.alm : (p.comp_desk ?? 1) > 0, setLoop = (v: boolean) => me ? ctl.setAlm(v) : set('comp_desk', v ? 1 : 0);
  const ftp0 = tr0('I(Bk_ftp)'), s0 = tr0('I(Bk_s)'), RF0 = 2.5;   // FTP and margin at the start (%); RF0 = the risk-free short rate r_mkt
  const t1_0 = tr0(me ? 'Bank_target_t1' : 'Comp_target_t1'), ns0 = tr0('Bank_target_nsfr'), nii0 = readTrace(result, 'Ledger:nii')?.[0] ?? null;
  return <div className="ceo-panel nodrag nowheel nopan" style={{ position: 'absolute', left: 12, right: 12, top: HEAD + 8, bottom: 10 }} onClick={e => e.stopPropagation()}>
    <div className="ceo-build"><button className="primary small" disabled={!ctl.pending} onClick={() => ctl.build?.()}>Build</button>
      <small>{ctl.pending ? 'Changes not built yet: press Build, then Play.' : 'Choices take effect from the decision year. Change them, press Build, then Play.'}</small></div>
    <div className="ceo-row" title="Covid, the 2008 financial crisis (deposits withdrawn, interbank premium), income and the historical subsidy. Off: a calm economy with flat income, so only your choices move the system. On: the shocks, with income growing smoothly at its historical average, 1.53% a year."><span>Historical shocks</span>
      <span className="segmented small" role="group" aria-label="Historical shocks">{([['Off', 0], ['On', 2]] as const).map(([t, m]) => { const cur = !HIST.some(k => (p[k] ?? 0) > 0) ? 0 : 2;
        return <button key={t} className={cur === m ? 'active' : ''} aria-pressed={cur === m} title={m === 2 ? 'Covid, the 2008 crisis and the historical subsidy; income grows smoothly at 1.53% a year, the average of the historical path' : undefined}
          onClick={() => HIST.forEach(k => set(k, m === 0 ? 0 : k === 'income_hist' ? m : ctl.def[k]))}>{t}</button>; })}</span></div>
    {num('Decision year', 'step_year', 0.5, 1, 25, v => 'year ' + (result.year[0] + v).toFixed(1))}
    {(() => { const k = me ? 'desk_nii' : 'comp_desk_nii', on = (p[k] ?? 0) > 0;   // 11 Dec 2026: both banks choose their controller
      return <div className="ceo-row" title="What the ALM desk steers on. Tier 1 & NSFR: two PI loops to the two targets. Net interest income: one PI loop on the measured NII (interest income − interest expense) that moves the margin; the FTP is then the ALCO's."><span>Desk steers on</span>
      <span className="segmented small" role="group" aria-label={`${me ? 'My Bank' : 'Competitor'} desk steers on`}>
        <button className={!on ? 'active' : ''} aria-pressed={!on} onClick={() => set(k, 0)}>Tier 1 & NSFR</button>
        <button className={on ? 'active' : ''} aria-pressed={on} onClick={() => set(k, 1)}>Net interest income</button></span></div>; })()}
    {me && ctl.setLawCmp && <div className="ceo-row" title="Runs the same scenario with the other control law as well; every plot in the statements and metrics then shows both (dashed: the other law). Needs closed loop: in open loop both laws give the same run."><span>Compare control laws<small className="muted" style={{ display: 'block' }}>green: NII desk · purple: Tier 1 & NSFR desk</small></span>
      <span className="segmented small" role="group" aria-label="Compare control laws"><button className={!ctl.lawCmp ? 'active' : ''} aria-pressed={!ctl.lawCmp} onClick={() => ctl.setLawCmp!(false)}>Off</button>
        <button className={ctl.lawCmp ? 'active' : ''} aria-pressed={!!ctl.lawCmp} onClick={() => ctl.setLawCmp!(true)}>On</button></span></div>}
    {me && <>
      {/* rate build-up (11 Dec 2026): risk-free + the ALCO's funding premium = FTP; + the ALCO margin; + the department's add-on */}
      <h5>1 · Funding price (FTP), set by the ALCO</h5>
      {num('FTP over risk-free', 'alco_ftp_pp', 0.05, -2, 2, v => `${f2(ftp0 == null ? null : ftp0 - RF0 + v, 2)} pp (${sg(v)})`, 'The funding premium the ALCO adds to the risk-free rate at each maturity. Every client rate moves with it.')}
      <h5>2 · Margin, set by the ALCO</h5>
      {num('Margin', 'alco_s_pp', 0.05, -2, 2, v => `${f2(s0 == null ? null : s0 + v, 2)} pp (${sg(v)})`, 'Loan rate minus savings rate: half on top of the FTP for loans, half below it for savings. With the desk closed loop, the desk adds its own correction on top.')}
    </>}
    <h5>{me ? '3 · ALM desk targets' : 'Risk appetite (targets for the ALM desk)'}</h5>
    {nii ? <>
      {num('NII target', 'alco_nii_pct', 2.5, -30, 30, v => `${f2(nii0 == null ? null : nii0 * (1 + v / 100), 2)} a year (${sg(v, 1)}%)`, 'Net interest income the desk steers to, as a change from the start NII. The desk moves the margin (mortgage rate up, savings rate down)')}
      {/* 11 Dec 2026 (Jesse): Tier 1 and NSFR as hard floors (switching regime) */}
      {num('Tier 1 floor', 't1_floor_pct', 0.5, 6, 20, v => `${v.toFixed(1)}%`, `Hard floor: below it the Tier 1 override takes over the margin from the NII loop (demo value; start ${f2(tr0('I(Bk_t1)'), 1)}%)`)}
      {num('NSFR floor', 'nsfr_floor_pct', 5, 100, 150, v => `${v.toFixed(0)}%`, `Hard floor: below it the NSFR override raises the FTP (demo value; start ${f2(tr0('I(Bk_nsfr)'), 0)}%)`)}
    </> : <>
      {num('Tier 1 target', me ? 'ceo_t1_pp' : 'ceo_c_t1_pp', 0.25, -4, 4, v => `${f2(t1_0 == null ? null : t1_0 + v, 2)}% (${sg(v)} pp)`, 'Higher = less risk appetite: the desk widens the spread to build capital')}
      {me && num('NSFR target', 'ceo_nsfr_pp', 5, -30, 30, v => `${f2(ns0 == null ? null : ns0 + v, 0)}% (${sg(v, 0)} pp)`, 'Higher = more stable funding: the desk raises the FTP')}
    </>}
    <h5>{me ? '4 · Add-ons of the departments' : 'Desired client rates (on top of the desk)'}</h5>
    {num(me ? 'Mortgages' : 'Mortgage rate', me ? 'step_rm_pp' : 'comp_rm_pp', 0.05, -2, 2, v => `${sg(v)} pp`, me ? 'The mortgage department adds this on top of FTP + margin' : undefined)}
    {num(me ? 'Savings' : 'Savings rate', me ? 'step_rs_pp' : 'comp_rs_pp', 0.05, -2, 2, v => `${sg(v)} pp`, me ? 'The savings department adds this to the savings rate (+ = pays savers more)' : undefined)}
    {num(me ? 'Loans to firms' : 'Loan rate', me ? 'step_rf_pp' : 'comp_rf_pp', 0.05, -2, 2, v => `${sg(v)} pp`, me ? 'The business-lending department adds this on top of FTP + margin' : undefined)}
    <h5>ALM desk</h5>
    <div className={'ceo-row' + (me ? ' tour-focus' : '')}><span>Feedback</span><span className="segmented small" role="group" aria-label={`${me ? 'My Bank' : 'Competitor'} feedback`}>
      <button className={loop ? 'active' : ''} aria-pressed={loop} onClick={() => setLoop(true)}>Closed loop</button><button className={!loop ? 'active' : ''} aria-pressed={!loop} onClick={() => setLoop(false)}>Open loop</button></span></div>
    {nii ? <>{gain('NII · Kp', 'Kp_nii')}{gain('NII · Ki', 'Ki_nii')}</> : !me && (p.comp_desk_nii ?? 0) > 0 ? <>{gain('NII · Kp', 'Kp_nii_c')}{gain('NII · Ki', 'Ki_nii_c')}</> : me ? <>{gain('FTP · Kp', 'Kp_ftp')}{gain('FTP · Ki', 'Ki_ftp')}{gain('Spread · Kp', 'Kp_s')}{gain('Spread · Ki', 'Ki_s')}</> : <>{gain('FTP · Kp', 'Kp_ftp_c')}{gain('FTP · Ki', 'Ki_ftp_c')}{gain('Spread · Kp', 'Kp_c')}{gain('Spread · Ki', 'Ki_c')}</>}
    <small className="muted">{nii ? 'Closed loop: the desk moves the margin until NII is on target, so an add-on or margin choice fades unless the NII target moves too.' : 'Closed loop: the desk steers back to the Tier 1 target, so a rate choice fades unless the target moves too.'} Open loop: the rate stays where the ALCO puts it.</small>
    <button className="ghost small" onClick={() => ALCO_KEYS[who].forEach(k => set(k, 0))}>Undo the ALCO's choices</button>
    <small className="muted">Decision year {yr}. Gains: one click = 20% stronger or weaker.</small>
  </div>;
}

// the rates chart is an option (Jesse, 30 Nov 2026): a chart button next to the bank's +, off by default
const CurveBtn = ({ on, toggle, who }: { on: boolean; toggle: () => void; who: string }) => <button className={'toggle nodrag curve-btn' + (on ? ' on' : '')} aria-pressed={on}
  aria-label={`${on ? 'Hide' : 'Show'} ${who}'s rates chart`} title={`${on ? 'Hide' : 'Show'} ${who}'s rates by maturity`} onClick={e => { e.stopPropagation(); toggle(); }}><ChartLine size={13}/></button>;
// the competitor joins or leaves the circuit (30 Nov 2026, Jesse): switched on it joins at rest, with My Bank's rates and holding
// its own start Tier 1, so what happens next comes from the choices made (the aggressive version is tour step 7)
const CompSwitch = ({ on, toggle }: { on: boolean; toggle: () => void }) => <span className="segmented small comp-switch nodrag" role="group" aria-label="Competitor in the market" onClick={e => e.stopPropagation()}>
  <button className={on ? 'active' : ''} aria-pressed={on} onClick={() => { if (!on) toggle(); }}>On</button><button className={!on ? 'active' : ''} aria-pressed={!on} onClick={() => { if (on) toggle(); }}>Off</button></span>;
// compare (30 Nov 2026, Jesse): one switch in both banks' Accounting; a plotted statement line then shows both banks
const CmpBtn = ({ on, toggle }: { on: boolean; toggle: () => void }) => <button className={'toggle nodrag cmp-btn' + (on ? ' on' : '')} aria-pressed={on}
  aria-label={on ? 'Stop comparing the banks' : 'Compare the banks in the plots'} title={on ? 'Plots: this bank only' : 'Plots: My Bank (blue) and the competitor (amber) on the same plot'} onClick={e => { e.stopPropagation(); toggle(); }}>⇄ compare</button>;
function BankCurve({ r, result, at, shockIdx, comp = false }: { r: R; result: Result; at: number; shockIdx: number | null; comp?: boolean }) {
  const v = (k: string, i = at) => readTrace(result, k)?.[i] ?? null;
  // the competitor: savings and mortgages only (no firm loans)
  const bank = (i: number) => (comp ? [[0, v('I(Bk_rsc)', i)], [10, v('I(Bk_rfc)', i)], [30, v('I(Bk_rmc)', i)]] : [[0, v('I(Bk_rs)', i)], [10, v('I(Bk_rf)', i)], [30, v('I(Bk_rm)', i)]]) as [number, number | null][];
  const mkt = [0, 2, 5, 10, 20, 30].map(T => [T, v('Yield:' + T)] as [number, number | null]);
  const W = r.w - 16, H = r.h - 72, L = 34, lo = -2, hi = 6, sx = (T: number) => L + T / 30 * (W - L - 14), sy = (y: number) => 6 + (hi - y) / (hi - lo) * (H - 28);
  const pl = (p: [number, number | null][]) => p.filter(q => q[1] != null).map(q => `${sx(q[0])},${sy(q[1]!)}`).join(' ');
  const now = bank(at), before = shockIdx != null && at > shockIdx ? bank(shockIdx) : null, name = ['savings', 'loans', 'mortgages'];
  return <div className="bus-yield bank-curve" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
    <b>{comp ? "Competitor's rates" : "My Bank's rates"}</b> <small>at year {result.year[at].toFixed(1)} · {comp ? 'u₂ᶜ savings · u₃ᶜ loans · u₁ᶜ mortgages' : 'u₂ savings · u₃ loans · u₁ mortgages'}</small>
    <svg width={W} height={H} role="img" aria-label={`${comp ? "Competitor's" : "My Bank's"} rates by maturity`}>
      {[lo, 0, 2, 4, hi].map(y => <g key={y}><line x1={L} x2={W - 8} y1={sy(y)} y2={sy(y)} stroke="#e4e2ea"/><text x={L - 4} y={sy(y) + 3} textAnchor="end" className="mini-tick">{y}%</text></g>)}
      {[0, 10, 20, 30].map(T => <text key={T} x={sx(T)} y={H - 6} textAnchor="middle" className="mini-tick">{T === 0 ? 'overnight' : T + ' yr'}</text>)}
      <polyline points={pl(mkt)} fill="none" stroke="#b9b5c9" strokeWidth={1.5}/>
      {before && <polyline points={pl(before)} fill="none" stroke="#4f7cac" strokeWidth={1.5} strokeDasharray="5 3"/>}
      <polyline points={pl(now)} fill="none" stroke="#2e5d8f" strokeWidth={2.2}/>
      {now.map(([T, y], i) => y != null && <g key={T}><circle cx={sx(T)} cy={sy(y)} r={4} fill="#2e5d8f"/>
        <text x={sx(T) + (T === 30 ? -6 : 6)} y={sy(y) - 7} textAnchor={T === 30 ? 'end' : 'start'} className="mini-tick" fill="#2e4a6b">{name[i]} {y.toFixed(2)}%</text></g>)}
    </svg>
    <small>Blue: {comp ? 'competitor' : 'My Bank'} (dashed: before the shock) · grey: market</small>
  </div>;
}

type DiagramData = { result: Result; o: Open; set: (k: string) => void; map: MapData; scenario: Scenario; desk: ReactNode; buses: boolean; sizes: Record<string, P>; resize: (k: string, s: P | null) => void; crisisOn: boolean; sot: string; sotRep: SotReport | null; setSot: (s: string) => void; cinfo?: CompInfo; ctl?: Ctl; autoPlots?: Record<string, string[]>; tourKey?: number ; lit?: string[] };
function Diagram({ data }: NodeProps<Node<DiagramData>>) {
  const { result, o, set, map, scenario, desk, buses, sizes, resize, crisisOn, sot, sotRep, setSot, cinfo, ctl, autoPlots, tourKey, lit } = data;
  const LIT = new Set(lit ?? []);  // lines behind an opened statement line (OriginCtx)
  const { at, playing } = useContext(Tick);
  const rf = useReactFlow();
  const fitH = useCallback((k: string, h: number) => { if (Math.abs((sizes['fit:' + k]?.[1] ?? 0) - h) > 2) resize('fit:' + k, [0, h]); }, [sizes, resize]);
  STRAIGHT.on = !buses;
  const g = geometry(o, map, sizes, (ctl?.p.desk_nii ?? 0) > 0), { R } = g, B = R.bank;
  // click a flow, a bus or a shock: a card with its plot over the run (as the plot cards in the control-loop view)
  // plot cards (30 Nov 2026, Jesse): several at once, each stays until its × (a click on the canvas no longer closes them)
  const [picks, setPicks] = useState<Pick[]>([]);
  const setPick = (p: Pick) => setPicks(ps => ps.some(x => x.kind === p.kind && x.id === p.id) ? ps : [...ps, p]);
  const closePick = (p: Pick) => setPicks(ps => ps.filter(x => !(x.kind === p.kind && x.id === p.id)));
  useEffect(() => { setPicks([]); }, [tourKey]);  // a new tour step closes the open plot cards (30 Nov 2026)
  // Close all (an empty open-set, a new object each time) closes the plot cards too (Jesse, 9 Dec 2026)
  useEffect(() => { if (!Object.keys(o).length) setPicks([]); }, [o]);
  // a tour step may open plot cards on the canvas (3 Dec 2026, e.g. the crisis disturbance): their positions are the
  // meters', known once drawn, so they open right after the first render of the step
  const cardPos = useRef<Record<string, P>>({}), cardsDone = useRef(-1), wantCards = tourKey ? BANK_TOUR[tourKey - 1]?.cards : undefined;
  useEffect(() => { if (!wantCards?.length || cardsDone.current === tourKey) return;
    const ps = wantCards.flatMap(w => { const at = cardPos.current[w.kind + ':' + w.id]; return at ? [{ kind: w.kind, id: w.id, at } as Pick] : []; });
    if (ps.length) { setPicks(ps); cardsDone.current = tourKey ?? -1; } });
  const hit = (pts: number[][], key: string, p: Pick, tip: string) => <polyline key={key + 'h'} points={pts.map(q => q.join(',')).join(' ')} fill="none" stroke="transparent" strokeWidth={14}
    style={{ pointerEvents: 'stroke', cursor: 'pointer' }} onClick={e => { e.stopPropagation(); setPick(p); }}><title>{tip}</title></polyline>;
  const flowOf = (id: string) => map.flows.find(f => f.id === id) ?? EXTRA_FLOWS.find(f => f.id === id);
  // A3: values at the cursor. norm: the value over its largest |value| of the run (dot speed); raw: for the meters
  const raw = (signal: string) => readTrace(result, signal)?.[at] ?? null;
  // the securities market is drawn while it is on and simulated (9 Dec 2026); sky blue, apart from the deposits' green
  const secOn = (ctl?.p.sec_on ?? 0) > 0 && readTrace(result, 'I(Securities)') != null, SECC = '#56b4e9';
  const norm = (signal: string) => { const s = readTrace(result, signal); if (!s) return 0; const m = Math.max(1e-9, ...s.map(x => Math.abs(x ?? 0))); return (s[at] ?? 0) / m; };
  const flowSig = (flow: string) => flowOf(flow)?.signal ?? '', effSig = (flow: string) => { const pt = flowOf(flow)?.port; return pt ? `V(${pt.node.toLowerCase()},${pt.ret.toLowerCase()})` : ''; };
  const fmt = (x: number | null) => x == null ? '–' : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2);
  const dots: DotPath[] = [];
  const compOn = (readTrace(result, 'I(Bk_mc)') ?? []).some(x => Math.abs(x ?? 0) > 1e-6), comp = R.comp;
  // the competitor's ports: the same banking book as My Bank (closed tile), so the same terminals on its own tile
  const compTerm = (flow: string): { p: P; q: P } => { const l = map.layouts.bank, w = (l.size as P)[0];
    const sideOf = ([x, y]: number[]) => x === 0 ? 'L' : x === w ? 'R' : y === 0 ? 'T' : 'B', side = sideOf(l.ports[flow]);
    const same = Object.keys(l.ports).filter(f => sideOf(l.ports[f]) === side).sort((a, b) => l.ports[a][side === 'L' ? 1 : 0] - l.ports[b][side === 'L' ? 1 : 0]), i = same.indexOf(flow);
    if (side === 'L') { const y = comp.y + 80 + i * (comp.h - 120) / same.length; return { p: [comp.x, y], q: [comp.x, y + LANE] }; }
    const x = comp.x + 50 + i * 60; return { p: [x, comp.y + comp.h], q: [x + LANE, comp.y + comp.h] }; };
  // a flow's dots on a wire drawn from the agent `from`: positive flow runs from its source to its target
  const flowDots = (pts: number[][], flow: string, from: string, color: string, key: string, ret = false) => {
    const f = flowOf(flow); if (!f) return; const sgn = (f.source === from ? 1 : -1) * (ret ? -1 : 1); dots.push({ key, pts, v: sgn * norm(f.signal), color }); };
  // a bank's own side of a flow (LED): signal, value at the cursor (+ in the flow's direction), dots (shared scale for
  // My Bank and the competitor, so equal money moves at equal speed); out = the points run away from the bank
  const ledSig = (flow: string, c = false) => LED[flow] ? (c ? 'LedgerC:' : 'Ledger:') + LED[flow][0] : '';
  const ledVal = (flow: string, c = false) => { const x = raw(ledSig(flow, c)); return x == null || !LED[flow] ? null : x * LED[flow][1]; };
  // the other side of a bank flow (households, firms, investors), in the same bank units: it receives exactly what the
  // banks send (My Bank + competitor), so both ends of a line show one number (Jesse, 2 Dec 2026: 'uniform the units')
  const sideSeries = (flow: string) => { if (!LED[flow]) return undefined; const k = LED[flow][1], me = readTrace(result, ledSig(flow)), cp = compOn ? readTrace(result, ledSig(flow, true)) : undefined;
    return me?.map((x, i) => x == null || (cp && cp[i] == null) ? null : k * (x + (cp ? cp[i]! : 0))) as (number | null)[] | undefined; };
  const sideVal = (flow: string) => sideSeries(flow)?.[at] ?? null;
  const ledDots = (pts: number[][], flow: string, c: boolean, color: string, key: string, out: boolean, ret = false) => {
    const f = flowOf(flow), s = readTrace(result, ledSig(flow, c)); if (!f || !s || !LED[flow]) return;
    const both = [...s, ...(readTrace(result, ledSig(flow, !c)) ?? [])], m = Math.max(1e-9, ...both.map(x => Math.abs(x ?? 0)));
    const sgn = ((f.source === 'bank') === out ? 1 : -1) * (ret ? -1 : 1);
    dots.push({ key, pts, v: sgn * LED[flow][1] * (s[at] ?? 0) / m, color }); };
  // the feedback switch on the e line (30 Nov 2026, Jesse): closed = closed loop; click to open or close the loop
  const fbSwitch = (x: number, y: number, closed: boolean, toggle: (() => void) | undefined, key: string) => { const c = closed ? SIG : FB_OFF;
    return <g key={key} className="fb-switch" style={{ cursor: toggle ? 'pointer' : undefined, pointerEvents: 'all' }} onClick={toggle ? e => { e.stopPropagation(); toggle(); } : undefined}>
      <title>{closed ? 'Feedback switch: closed loop. Click to open the loop (the desk then sets its rates without feedback).' : 'Feedback switch: open loop. Click to close the loop.'}</title>
      <rect x={x - 15} y={y - 15} width={30} height={30} rx={6} fill="#fff" stroke={c} strokeWidth={1.4}/>
      <circle cx={x} cy={y - 9} r={2.8} fill={c}/><circle cx={x} cy={y + 9} r={2.8} fill={c}/>
      <line x1={x} y1={y + 9} x2={closed ? x : x + 10} y2={closed ? y - 9 : y - 6} stroke={c} strokeWidth={2.2} strokeLinecap="round"/>
      <text x={x + 22} y={y + 4} className="bus-label" fill={c}>{closed ? 'closed loop' : 'open loop'}</text></g>; };
  // an e or f meter with its live value beside it (A3)
  // pos: where the value sits (right of the circle, or above / below it on a horizontal pair, clear of its partner)
  const meterAt = (c: P, q: string, value: number | null, color: string, key: string, onPick?: () => void, pos: 'r' | 'a' | 'b' = 'r') => <g key={key} style={{ cursor: onPick ? 'pointer' : undefined, pointerEvents: onPick ? 'all' : 'none' }} onClick={onPick ? ev => { ev.stopPropagation(); onPick(); } : undefined}>
    <title>{q === 'e' ? 'Effort e at the cursor: click to plot' : q === 'f' ? 'Flow f at the cursor: click to plot' : 'Value at the cursor: click to plot'}</title>
    <circle cx={c[0]} cy={c[1]} r={6.2} fill="#fff" stroke={color} strokeWidth={1.2}/><text x={c[0]} y={c[1] + 3} textAnchor="middle" className="bus-meter" fill={color}>{q}</text>
    {/* no value beside the circle (Jesse, 26 Nov 2026); the title and the click card give it */}<title>{fmt(value)}</title></g>;
  // As in the control-loop view: at both ends of a port pair an effort meter e (across flow and return) and a flow
  // meter f (on the flow line), open terminals, the flow's name and its direction. e and f open the flow's plot card.
  const along = (a: P, b: P, d: number): P => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L]; };
  const marks = (pf: P[], pq: P[], color: string, flow: string, key: string, reverse: boolean) => {
    const f = flowOf(flow), n = pf.length;
    let k = 1; for (let i = 2; i < n; i++) if (Math.hypot(pf[i][0] - pf[i - 1][0], pf[i][1] - pf[i - 1][1]) > Math.hypot(pf[k][0] - pf[k - 1][0], pf[k][1] - pf[k - 1][1])) k = i;
    const [a, b] = reverse ? [pf[k], pf[k - 1]] : [pf[k - 1], pf[k]], m: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], vert = Math.abs(a[0] - b[0]) < 0.5;
    const tri = along(a, b, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.7), ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
    const end = (A: P, B: P, RA: P, RB: P, j: number) => {
      const e1 = along(A, B, 11), e2 = along(RA, RB, 11), em: P = [(e1[0] + e2[0]) / 2, (e1[1] + e2[1]) / 2], fm = along(A, B, 27), t1 = along(A, B, 39), t2 = along(RA, RB, 39);
      const horiz = Math.abs(A[1] - B[1]) < 0.5, below = RA[1] > A[1];  // horizontal pair: f value on the flow's side, e value on the return's side
      const meter = (c: P, q: 'e' | 'f') => meterAt(c, q, raw(q === 'e' ? effSig(flow) : flowSig(flow)), color, q, () => setPick({ kind: q === 'e' ? 'ret' : 'flow', id: flow, at: c }),
        !horiz ? 'r' : (q === 'f') === below ? 'a' : 'b');
      return <g key={j}><line x1={e1[0]} y1={e1[1]} x2={e2[0]} y2={e2[1]} stroke={color} strokeWidth={1.2}/>
        <circle cx={t1[0]} cy={t1[1]} r={2.6} fill="#fff" stroke={color}/><circle cx={t2[0]} cy={t2[1]} r={2.6} fill="#fff" stroke={color}/>{meter(em, 'e')}{meter(fm, 'f')}</g>;
    };
    return <g key={key + 'm'}>
      {end(pf[0], pf[1], pq[0], pq[1], 0)}{end(pf[n - 1], pf[n - 2], pq[n - 1], pq[n - 2], 1)}
      <path d="M-6 -5L5 0L-6 5Z" fill={color} transform={`translate(${tri[0]} ${tri[1]}) rotate(${ang})`}/>
      <text className="bus-flow-name" fill={color} transform={`translate(${vert ? m[0] - 7 : m[0]} ${vert ? m[1] : m[1] - 7}) rotate(${vert ? -90 : 0})`} textAnchor="middle">{f?.short ?? flow}</text>
    </g>;
  };
  // a closed statement box shows its headline line at the cursor (A7)
  // sign: new mortgages are a cash outflow (negative in the statement); the headline shows them as a positive amount lent
  const HEADLINE: Record<string, [string, string, number]> = { inc: ['net_profit', 'net profit', 1], bal: ['assets', 'total assets', 1], cf: ['cf_mortgages', 'mortgage book growth a year', -1], key: ['tier1', 'Tier 1', 1] };
  const portInfo = () => { const v = (k: string) => readTrace(result, 'Ledger:' + k)?.[at]; const ev = v('ev'), d = v('duration'), c = v('convexity');
    return ev == null ? 'vintages · prepayment · EV' : `EV ${ev.toFixed(1)} · D ${d?.toFixed(2) ?? '–'} yr · C ${c == null ? '–' : (c < 0 ? '−' : '') + Math.abs(c).toFixed(1)} yr²`; };
  const euro = useEuro();
  const tileValue = (k: string, c = false) => { const [id, name, sgn] = HEADLINE[k], x0 = readTrace(result, (c ? 'LedgerC:' : 'Ledger:') + id)?.[at], x = x0 == null ? x0 : sgn * x0, u = (c ? result.ledger_comp : result.ledger)?.accounts[id]?.unit ?? '';
    const m = money(u, euro);   // 100 basis or EUR bn (money.ts)
    return <>{name} <b>{x == null ? '–' : u.startsWith('%') ? x.toFixed(1) + '%' : (x * m.k).toFixed(1) + (m.k !== 1 ? ' bn' : '')}</b></>; };
  const wires: ReactNode[] = [], over: ReactNode[] = [], rails: Record<string, { c: number; vertical: boolean; hi: number }> = {};  // over: drawn above the blocks (wires into an opened breadboard)
  const line = (pts: number[][], color: string, key: string, dash?: string, w = 2) =>
    <polyline key={key} points={pts.map(p => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth={w} strokeDasharray={dash}/>;
  const halo = (pts: number[][], color: string, key: string, w = 16) => <polyline key={key + 'halo'} className="bus-halo" points={pts.map(p => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round"/>;
  const arrow = (pts: number[][], color: string, key: string, label?: string, at2 = 0.5, lab?: P) => {  // lab: the label rotated along a vertical line, centred at lab
    const a = pts[pts.length - 2], b = pts[pts.length - 1], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const h = [[b[0] - 10 * Math.cos(ang - 0.4), b[1] - 10 * Math.sin(ang - 0.4)], b, [b[0] - 10 * Math.cos(ang + 0.4), b[1] - 10 * Math.sin(ang + 0.4)]];
    const i = Math.min(pts.length - 2, Math.floor(at2 * (pts.length - 1))), m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2], vert = pts[i][0] === pts[i + 1][0];
    return <g key={key}>{line(pts, color, key + 'l')}<polyline points={h.map(p => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth={2}/>
      {label && (lab ? <text textAnchor="middle" className="bus-label" fill={color} transform={`translate(${lab[0] - 5} ${lab[1]}) rotate(-90)`}>{label}</text>
        : <text x={m[0] + (vert ? 10 : 0)} y={m[1] + (vert ? 4 : -7)} textAnchor={vert ? 'start' : 'middle'} className="bus-label" fill={color}>{label}</text>)}</g>;
  };
  const dot = (p: P, c: string, k: string) => <circle key={k} cx={p[0]} cy={p[1]} r={4.5} fill={c} stroke="#fff" strokeWidth={1.2}/>;
  // ---- buses: each flow's port (f rail) and return (u rail) branch to the rails
  for (const bus of BUSES) {
    if (!o.hm && HM2.includes(bus.a) && HM2.includes(bus.b)) continue;  // inside the closed Housing Market
    const ends = bus.flows.flatMap(f => [terminal(map, g, o, bus.a, f), terminal(map, g, o, bus.b, f)]);
    const vertical = ends.every(e => e.side === 'L' || e.side === 'R');
    const box = (id: string) => !o.hm && HM2.includes(id) ? R.hm : R[id], A = box(bus.a), Bb = box(bus.b);
    // rail position: in the gap between the two agents (vertical buses) or between / below them (horizontal)
    const off = ((bus.k ?? 0) - ((bus.n ?? 1) - 1) / 2) * 140;  // two buses of one market side by side (room for their mux bars)
    const gapBank = o.hm ? null : (g.econR + R.bank.x) / 2;  // closed Housing Market: the gap between the real economy and the bank
    const c = vertical ? (bus.id === 'mortgage' ? gapBank !== null ? gapBank - 70 : g.c2 + g.w2 + 210 : bus.id === 'deposit' ? gapBank !== null ? gapBank + 90 : g.c2 + g.w2 + 370 : (Math.min(A.x + A.w, Bb.x + Bb.w) + Math.max(A.x, Bb.x)) / 2 - LANE / 2 + off)
      : bus.id === 'firm' ? Math.max(R.firms.y + R.firms.h, R.households.y + R.households.h, Bb.y + Bb.h, R.comp.y + R.comp.h, R.gov.y + R.gov.h, R.sec.y + R.sec.h) + 70 : (A.y + A.h + Bb.y) / 2 - LANE / 2;  // horizontal pair on one line, side by side (their ports do not overlap)
    if (!buses || (HM2.includes(bus.a) && HM2.includes(bus.b))) {  // inside the Housing Market: always port to port (M. Mendel)
      // Ports view: the same port pairs, each flow wired straight from one agent's terminal to the other's (solid = flow
      // f, dashed = return), in its own lane through the gap where the bus would be
      // lanes: the flow that must turn first gets the lane nearest its start, and the return turns on the side that keeps
      // it clear of its own flow line (no crossings for pairs that run the same way)
      const ax = (t: { p: P }) => vertical ? t.p[0] : t.p[1], ay = (t: { p: P }) => vertical ? t.p[1] : t.p[0];
      const order = bus.flows.map((_, j) => j).sort((i, j) => { const [a1, b1] = ax(ends[2 * i]) < ax(ends[2 * i + 1]) ? [ends[2 * i], ends[2 * i + 1]] : [ends[2 * i + 1], ends[2 * i]];
        const [a2] = ax(ends[2 * j]) < ax(ends[2 * j + 1]) ? [ends[2 * j], ends[2 * j + 1]] : [ends[2 * j + 1], ends[2 * j]]; const down = ay(b1) >= ay(a1); return down ? ay(a2) - ay(a1) : ay(a1) - ay(a2); });
      bus.flows.forEach((flow, j) => {
        const f = flowOf(flow), lane = c + order.indexOf(j) * 22 - (bus.flows.length - 1) * 11, [ea, eb] = [ends[2 * j], ends[2 * j + 1]];
        const [lo, hi] = ax(ea) < ax(eb) ? [ea, eb] : [eb, ea], down = ay(hi) >= ay(lo), qs = Math.sign(ay({ p: lo.q }) - ay(lo)) || 1;
        const via = (a: P, b: P, x: number): number[][] => vertical ? [a, [x, a[1]], [x, b[1]], b] : [a, [a[0], x], [b[0], x], b];
        const pf = via(ea.p, eb.p, lane), pq = via(ea.q, eb.q, lane + (down === (qs > 0) ? -9 : 9));
        wires.push(line(pf, bus.color, `${bus.id}${j}p`)); wires.push(line(pq, bus.color, `${bus.id}${j}q`));
        flowDots(pf, flow, bus.a, bus.color, `${bus.id}${j}p`); flowDots(pq, flow, bus.a, bus.color, `${bus.id}${j}q`, true);
        wires.push(hit(pf, `${bus.id}${j}p`, { kind: 'flow', id: flow, at: pf[1] as P }, `${f?.label ?? flow}: click to plot`));
        wires.push(hit(pq, `${bus.id}${j}q`, { kind: 'ret', id: flow, at: pq[1] as P }, `${f?.label ?? flow} · incentive (return): click to plot`));
        over.push(marks(pf as P[], pq as P[], bus.color, flow, `${bus.id}${j}`, f?.source === bus.b));
      });
      continue;
    }
    const taps: P[] = [];
    // MUX (Jesse, 2 Dec 2026): principal and interest are two channels, not one node. Each agent's port pairs end on its
    // own mux bar; one cable from the bar joins the bus, which carries the channels side by side (each channel its own
    // node: the agents on it share it, the channels are never added). Without a mux (one flow) the lines tap the rails.
    const MUX = bus.flows.length > 1, MUXD = 46;
    const groups: Record<string, P[]> = {};
    const muxEnd = (pt: P, grp: string): P => { const side = (vertical ? pt[0] : pt[1]) < c + LANE / 2 ? -1 : 1, m = side < 0 ? c - MUXD : c + LANE + MUXD;
      const end: P = vertical ? [m, pt[1]] : [pt[0], m]; (groups[grp + side] ??= []).push(end); return end; };
    const branch = (pt: P, k: number, key: string, flow: string, ret = false, dash?: string, grp = '') => {  // ret: the return (e) line
      const end: P = MUX ? muxEnd(pt, grp) : vertical ? [c + k, pt[1]] : [pt[0], c + k]; taps.push(end);
      const f = flowOf(flow);
      if (LIT.has(bus.id)) wires.push(halo([pt, end], bus.color, key));
      wires.push(line([pt, end], bus.color, key, dash)); if (!MUX) wires.push(dot(end, bus.color, key + 'd'));
      if (!ret) { const dl = Math.hypot(end[0] - pt[0], end[1] - pt[1]) || 1, dd = Math.min(30, dl / 2.5), s0 = dd + 30, tw = ((f?.short ?? flow).length * 4.4) / 2, sAt = s0 < dl - 10 ? Math.max(s0 + tw, Math.min(s0 + tw + 6, dl - 14 - tw)) : dl / 2;  // the whole name just past the meters, clear of the bar  // the flow's name on its line, past the f and e meters (7 Dec 2026)
        const mx = pt[0] + (end[0] - pt[0]) * sAt / dl, my = pt[1] + (end[1] - pt[1]) * sAt / dl, vert = Math.abs(pt[0] - end[0]) < 0.5;
        wires.push(<text key={key + 'n'} className="bus-branch-name" fill={bus.color} textAnchor="middle" transform={`translate(${vert ? mx - 5 : mx} ${vert ? my : my - 4}) rotate(${vert ? -90 : 0})`}>{f?.short ?? flow}</text>); }
      wires.push(hit([pt, end], key, { kind: ret ? 'ret' : 'flow', id: flow, at: end, who: grp }, `${f?.label ?? flow}${ret ? ' · incentive (return)' : ''}: click to plot`));
    };
    // the competitor on the same bus as My Bank (dotted while it is switched off)
    // its flows and rates from its own statements (firm credit too since 30 Nov 2026)
    if (bus.b === 'bank') bus.flows.forEach((f, j) => { const t = compTerm(f); ([[t.p, 0, 'p'], [t.q, LANE, 'q']] as const).forEach(([pt, k, s2]) => {
      const end: P = MUX ? muxEnd(pt, 'comp') : vertical ? [c + k, pt[1]] : [pt[0], c + k]; taps.push(end); if (LIT.has(bus.id) && compOn) wires.push(halo([pt, end], bus.color, `${bus.id}c${j}${s2}`)); wires.push(line([pt, end], bus.color, `${bus.id}c${j}${s2}`, compOn ? undefined : '2 4')); if (!MUX) wires.push(dot(end, bus.color, `${bus.id}c${j}${s2}d`));
      if (compOn) { ledDots([pt, end], f, true, bus.color, `${bus.id}c${j}${s2}`, true, s2 === 'q');
        // its flow line opens its flow; its return line its rate on this line (the effort), as the e circle (30 Nov 2026)
        wires.push(hit([pt, end], `${bus.id}c${j}${s2}`, s2 === 'q' ? { kind: 'ce', id: bus.id, at: end } : { kind: 'cflow', id: f, at: end }, s2 === 'q' ? 'Competitor: its rate on this line (effort): click to plot' : `Competitor: ${LED[f]?.[2] ?? f}: click to plot`)); } });
      if (compOn) { const fm: P = vertical ? [t.p[0] - 30, t.p[1]] : [t.p[0], t.p[1] + 30], em: P = vertical ? [t.p[0] - 52, t.p[1] + LANE / 2] : [t.p[0] + LANE / 2, t.p[1] + 52];
        over.push(meterAt(fm, 'f', ledVal(f, true), bus.color, `${bus.id}c${j}mf`, () => setPick({ kind: 'cflow', id: f, at: fm })));
        if (j === 0) over.push(meterAt(em, 'e', raw(bus.id === 'deposit' ? 'LedgerC:srate' : bus.id === 'firm' ? 'LedgerC:frate' : 'LedgerC:rate'), bus.color, `${bus.id}c${j}me`, () => setPick({ kind: 'ce', id: bus.id, at: em }))); } });
    ends.forEach((e, i) => { const f = bus.flows[Math.floor(i / 2)], who = i % 2 ? bus.b : bus.a; branch(e.p, 0, `${bus.id}${i}p`, f, false, undefined, who); branch(e.q, LANE, `${bus.id}${i}q`, f, true, undefined, who);
      if (who === 'bank' && LED[f]) { ledDots([e.p, taps[taps.length - 2]], f, false, bus.color, `${bus.id}${i}p`, true); ledDots([e.q, taps[taps.length - 1]], f, false, bus.color, `${bus.id}${i}q`, true, true); }
      else { flowDots([e.p, taps[taps.length - 2]], f, who, bus.color, `${bus.id}${i}p`); flowDots([e.q, taps[taps.length - 1]], f, who, bus.color, `${bus.id}${i}q`, true); }
      // A3: e and f meters at the boundary port, on the branch just outside the block
      const t = taps[taps.length - 2], dl = Math.hypot(t[0] - e.p[0], t[1] - e.p[1]) || 1, u: P = [(t[0] - e.p[0]) / dl, (t[1] - e.p[1]) / dl], dd = Math.min(30, dl / 2.5);
      const fm: P = [e.p[0] + u[0] * dd, e.p[1] + u[1] * dd], em: P = [(e.p[0] + e.q[0]) / 2 + u[0] * (dd + 18), (e.p[1] + e.q[1]) / 2 + u[1] * (dd + 18)];
      const mine = who === 'bank' && !!LED[f];
      over.push(meterAt(fm, 'f', mine ? ledVal(f) : LED[f] ? sideVal(f) : raw(SIDE[f]?.[who]?.[0] ?? flowSig(f)), bus.color, `${bus.id}${i}mf`, () => setPick({ kind: mine ? 'bflow' : 'flow', id: f, at: fm, who }), vertical ? 'a' : 'r'));
      over.push(meterAt(em, 'e', raw(effSig(f)), bus.color, `${bus.id}${i}me`, () => setPick({ kind: 'ret', id: f, at: em }), vertical ? 'b' : 'r')); });
    const joins: P[] = [];
    if (MUX) for (const [gk, pts] of Object.entries(groups)) {
      const al = pts.map(q => vertical ? q[1] : q[0]), a0 = Math.min(...al) - 8, a1 = Math.max(...al) + 8, mid = (a0 + a1) / 2, side = gk.endsWith('-1') ? -1 : 1;
      const m = vertical ? pts[0][0] : pts[0][1], rail = c + LANE / 2, j: P = vertical ? [rail, mid] : [mid, rail]; joins.push(j);
      over.push(<g key={bus.id + 'mux' + gk}><title>{`MUX: ${bus.flows.length} channels (${bus.flows.map(x => flowOf(x)?.short ?? x).join(' · ')}), each with its flow f and its return e, bundled into one cable. The channels are not added: each is its own node.`}</title>
        <rect x={vertical ? m - (side < 0 ? 0 : 7) : a0} y={vertical ? a0 : m - (side < 0 ? 0 : 7)} width={vertical ? 7 : a1 - a0} height={vertical ? a1 - a0 : 7} rx={1.5} fill={bus.color}/></g>);
      wires.push(<g key={bus.id + 'cab' + gk}><line x1={vertical ? (side < 0 ? m + 7 : m - 7) : mid} y1={vertical ? mid : (side < 0 ? m + 7 : m - 7)} x2={j[0]} y2={j[1]} stroke={bus.color} strokeWidth={7} strokeLinecap="round"/>
        <line x1={vertical ? (side < 0 ? m + 7 : m - 7) : mid} y1={vertical ? mid : (side < 0 ? m + 7 : m - 7)} x2={j[0]} y2={j[1]} stroke="#fff" strokeWidth={1.5} strokeOpacity={0.7}/>{dot(j, bus.color, bus.id + 'j' + gk)}</g>);
    }
    const along = (MUX ? joins : taps).map(t => vertical ? t[1] : t[0]), lo = Math.min(...along) - 24, hi = Math.max(...along) + 24; rails[bus.id] = { c, vertical, hi };
    wires.unshift(<g key={bus.id + 'rails'}>
      {LIT.has(bus.id) && halo(vertical ? [[c + LANE / 2, lo], [c + LANE / 2, hi]] : [[lo, c + LANE / 2], [hi, c + LANE / 2]], bus.color, bus.id + 'rail', LANE + 30)}
      {MUX ? <>{/* the cable: the channels side by side, each its own node (a white line per channel) */}
        <line x1={vertical ? c + LANE / 2 : lo} x2={vertical ? c + LANE / 2 : hi} y1={vertical ? lo : c + LANE / 2} y2={vertical ? hi : c + LANE / 2} stroke={bus.color} strokeWidth={LANE + 8} strokeLinecap="round"/>
        {bus.flows.map((_, q) => { const d = (q - (bus.flows.length - 1) / 2) * 7; return <line key={q} x1={vertical ? c + LANE / 2 + d : lo + 6} x2={vertical ? c + LANE / 2 + d : hi - 6} y1={vertical ? lo + 6 : c + LANE / 2 + d} y2={vertical ? hi - 6 : c + LANE / 2 + d} stroke="#fff" strokeWidth={1.5} strokeOpacity={0.75}/>; })}</>
        : [0, LANE].map(k => <line key={k} x1={vertical ? c + k : lo} x2={vertical ? c + k : hi} y1={vertical ? lo : c + k} y2={vertical ? hi : c + k} stroke={bus.color} strokeWidth={6} strokeLinecap="round"/>)}
      <text x={vertical ? (bus.id === 'mortgage' ? c - 10 : c + LANE / 2) : bus.n && !bus.k ? lo - 14 : hi + 14} y={vertical ? ((bus.n && !bus.k) || bus.id === 'deposit' || bus.id === 'mortgage' ? hi + 22 : lo - 12)  /* a market's two buses: one name under, one above */ : c + LANE} textAnchor={vertical ? (bus.id === 'mortgage' ? 'end' : 'middle') : bus.n && !bus.k ? 'end' : 'start'} className="bus-name" fill={bus.color}>{bus.label}</text>
      {(cardPos.current['bus:' + bus.id] = vertical ? [c + LANE, lo + 40] : [lo + 40, c + LANE], null)}
      {hit(vertical ? [[c + LANE / 2, lo], [c + LANE / 2, hi]] : [[lo, c + LANE / 2], [hi, c + LANE / 2]], bus.id + 'rail', { kind: 'bus', id: bus.id, at: vertical ? [c + LANE, lo + 40] : [lo + 40, c + LANE] }, `${bus.label}: click to plot its flows`)}
    </g>);
  }
  // ---- the bank in the middle: the real economy on its left, the Financial sector (empty for now) on its right,
  // joined by the interbank bus (a money bus)
  const IB = '#b4609a', ibY = B.y + B.h - 60;  // interbank bus: reddish purple
  // the Financial sector (M. Mendel, 26 Nov 2026: scaffolding only): open, the two counterparties the model already has
  // open: shrunk to its content plus a fixed margin (A7); the central bank is DNB, also the supervisor (B1)
  const RX = Math.max(B.x + B.w + 150, comp.x + comp.w + 60);  // the interbank rail: right of My Bank and of the competitor
  // the central bank (Jesse, 7 Dec 2026): not part of the Financial sector, an agent on its own under it, on the same
  // interbank bus (reserves, lending at the marginal rate)
  // the risk-free curve sits in the central bank (Jesse, 7 Dec 2026): the ECB sets its short end and publishes the AAA curve
  const fs: R = { x: RX + 170, y: B.y + 60, w: TILE[0], h: TILE[1] };   // Other banks (9 Dec 2026: no longer a Financial sector that opens)
  const ob: R = { x: fs.x + 40, y: fs.y + HEAD + 30, w: 260, h: 90 };
  const cbk: R = o.cb ? { x: fs.x, y: fs.y + fs.h + 50, w: 340, h: HEAD + 64 + 250 + 24 } : { x: fs.x, y: fs.y + fs.h + 50, w: TILE[0], h: 110 };
  // the interbank bus (Jesse, 27 Nov 2026): two port pairs like the other buses, interbank loans (net borrowing from the
  // financial sector) and interbank interest; the efforts are the rates the financial sector sets, the risk-free curve
  const IBP = 30, ibY2 = ibY + IBP;  // the interest pair runs 30 px below the loans pair
  { const rx = RX, ends: [number, number, string][] = [[fs.x, fs.y + fs.h / 2 - LANE / 2 - IBP / 2, ''], [cbk.x, cbk.y + Math.min(cbk.h / 2, 55) - LANE / 2 - IBP / 2, 'central bank']];
    const cY = comp.y + comp.h - 60, ys = [ibY, ibY2, cY, cY + IBP, ...ends.flatMap(e => [e[1], e[1] + IBP])], lo = Math.min(...ys) - 24, hi = Math.max(...ys) + LANE + 24;
    const g2: ReactNode[] = [];
    if (LIT.has('interbank')) g2.push(halo([[rx + LANE / 2, lo], [rx + LANE / 2, hi]], IB, 'ibrail', LANE + 30));
    if (LIT.has('house')) g2.push(<rect key="hmhalo" className="bus-halo" x={R.hm.x - 8} y={R.hm.y - 8} width={R.hm.w + 16} height={R.hm.h + 16} rx={14} fill="none" stroke="#c98a3c" strokeWidth={14}/>);
    // MUX (Jesse, 2 Dec 2026), as on the other money buses: loans and interest are two channels. Each side's two port
    // pairs end on a mux bar in the bus colour; one cable from the bar joins the bus, which carries the channels side by side.
    const MXD = 46, mxL = rx - MXD, mxR = rx + LANE + MXD, rc = rx + LANE / 2, joinsY: number[] = [];
    const mux = (m: number, side: -1 | 1, y0: number, y1: number, k: string, dash?: string) => { const a0 = y0 - 8, a1 = y1 + 8, mid = (a0 + a1) / 2; joinsY.push(mid);
      g2.push(<g key={'ibmux' + k} opacity={dash ? 0.5 : 1}><title>Interbank: 2 channels (loans · interest), each with its flow f and its return e, bundled into one cable. The channels are not added: each is its own node.</title>
        <rect x={side < 0 ? m : m - 7} y={a0} width={7} height={a1 - a0} rx={1.5} fill={IB}/>
        <line x1={side < 0 ? m + 7 : m - 7} y1={mid} x2={rc} y2={mid} stroke={IB} strokeWidth={7} strokeLinecap="round"/>
        <line x1={side < 0 ? m + 7 : m - 7} y1={mid} x2={rc} y2={mid} stroke="#fff" strokeWidth={1.5} strokeOpacity={0.7}/>
        <circle cx={rc} cy={mid} r={4.5} fill={IB} stroke="#fff" strokeWidth={1.2}/></g>); };
    const pair = (x0: number, y: number, k: string, dash?: string, toY?: number, dx = 0) => {  // one port pair from x0 at y to its mux (bus view) or to toY (ports view)
      if (buses) g2.push(line([[x0, y], [mxL, y]], IB, k + 'p', dash), line([[x0, y + LANE], [mxL, y + LANE]], IB, k + 'q', dash));
      else g2.push(line([[x0, y], [rx + dx, y], [rx + dx, toY!]], IB, k + 'p', dash), line([[x0, y + LANE], [rx + dx + LANE, y + LANE], [rx + dx + LANE, toY! + LANE]], IB, k + 'q', dash)); };
    pair(B.x + B.w, ibY, 'ibl', undefined, ibY); pair(B.x + B.w, ibY2, 'ibi', undefined, ibY2, IBP);
    if (buses) mux(mxL, -1, ibY, ibY2 + LANE, 'me');
    // the competitor's port pairs on the same bus (dotted while it is switched off)
    pair(comp.x + comp.w, cY, 'ibcl', compOn ? undefined : '2 4', ibY); pair(comp.x + comp.w, cY + IBP, 'ibci', compOn ? undefined : '2 4', ibY2, IBP);
    if (buses) mux(mxL, -1, cY, cY + IBP + LANE, 'comp', compOn ? undefined : '2 4');
    if (compOn) ([['cloans', cY, 'cf_ib_loans', 'ib_loan_rate'], ['cinterest', cY + IBP, 'ib_interest', 'rfr_short']] as const).forEach(([id, y, fk, ek]) => {
      const v = -norm('LedgerC:' + fk), x0 = comp.x + comp.w;
      dots.push({ key: 'ibc' + id, pts: [[x0, y], [mxL, y]], v, color: IB }, { key: 'ibcq' + id, pts: [[x0, y + LANE], [mxL, y + LANE]], v: -v, color: IB });
      const fm: P = [x0 + 30, y], em: P = [x0 + 52, y + LANE / 2];
      over.push(meterAt(fm, 'f', raw('LedgerC:' + fk), IB, 'ibcmf' + id, () => setPick({ kind: 'ibf', id, at: fm }), 'a'));
      over.push(meterAt(em, 'e', raw('LedgerC:' + ek), IB, 'ibcme' + id, () => setPick({ kind: 'ibe', id, at: em }), 'b')); });
    ends.forEach(([ex, ey, nm], k) => {
      [0, 1].forEach(j => { const y = ey + j * IBP, x1 = rx + j * IBP;
        if (buses) { g2.push(line([[mxR, y], [ex, y]], IB, `ib3${k}${j}`)); g2.push(line([[mxR, y + LANE], [ex, y + LANE]], IB, `ib4${k}${j}`)); }
        else { const y0 = j ? ibY2 : ibY; g2.push(line([[x1, y0], [x1, y], [ex, y]], IB, `ib3${k}${j}`)); g2.push(line([[x1 + LANE, y0 + LANE], [x1 + LANE, y + LANE], [ex, y + LANE]], IB, `ib4${k}${j}`)); } });
      if (buses) mux(mxR, 1, ey, ey + IBP + LANE, 'fs' + k);
      if (nm) g2.push(<text key={'ibn' + k} x={(rx + IBP + LANE + ex) / 2} y={ey - 8} textAnchor="middle" className="bus-label" fill={IB}>{nm}</text>);
    });
    if (buses) { const clo = Math.min(...joinsY) - 24, chi = Math.max(...joinsY) + 24;  // the cable: two channels side by side (a white line each)
      g2.unshift(<line key="ibcable" x1={rc} x2={rc} y1={clo} y2={chi} stroke={IB} strokeWidth={LANE + 8} strokeLinecap="round"/>,
        ...[-3.5, 3.5].map(d => <line key={'ibch' + d} x1={rc + d} x2={rc + d} y1={clo + 6} y2={chi - 6} stroke="#fff" strokeWidth={1.5} strokeOpacity={0.75}/>));
      void lo; void hi;
      g2.push(<text key="ibname" x={rx + LANE / 2} y={clo - 12} textAnchor="middle" className="bus-name" fill={IB}>Interbank (€)</text>); }
    // flow names on My Bank's two pairs
    g2.push(<text key="ibln" x={B.x + B.w + 95} y={ibY - 4} textAnchor="middle" className="bus-branch-name" fill={IB}>interbank loans</text>,
      <text key="ibin" x={B.x + B.w + 95} y={ibY2 - 4} textAnchor="middle" className="bus-branch-name" fill={IB}>interbank interest</text>);
    wires.push(<g key="ib">{g2}</g>);
    // f and e at My Bank's port: loans (f = net borrowing per year, e = the rate of other banks); interest (f = net
    // interest paid, e = the risk-free rate; its card shows the curve at 3 months, 10 and 30 years)
    const L = (id: string) => raw('Ledger:' + id);
    ([['loans', ibY, 'cf_ib_loans', 'ib_loan_rate'], ['interest', ibY2, 'ib_interest', 'rfr_short']] as const).forEach(([id, y, fk, ek]) => {
      const v = -norm('Ledger:' + fk);  // positive = into My Bank, right to left
      dots.push({ key: 'ibf' + id, pts: [[B.x + B.w, y], [rx - 46, y]], v, color: IB }, { key: 'ibq' + id, pts: [[B.x + B.w, y + LANE], [rx - 46, y + LANE]], v: -v, color: IB });
      const fm: P = [B.x + B.w + 30, y], em: P = [B.x + B.w + 52, y + LANE / 2];
      cardPos.current['ibf:' + id] = fm;
      over.push(meterAt(fm, 'f', L(fk), IB, 'ibmf' + id, () => setPick({ kind: 'ibf', id, at: fm }), 'a'));
      over.push(meterAt(em, 'e', L(ek), IB, 'ibme' + id, () => setPick({ kind: 'ibe', id, at: em }), 'b')); }); }
  // ---- disturbances d: Covid (and the other active shocks) into the firms' breadboard, the subsidy into households
  const dMeter = (pts: number[][], id: string, key: string, color = '#c0392b') => { const d = map.disturbances.find(x => x.id === id); const sig = id === 'd_others' ? 'I(Bk_shape)' /* crisis intensity 0..1: zero outside the crisis */ : d?.signal ?? '';
    const a = pts[pts.length - 2], b = pts[pts.length - 1], c: P = [a[0] + (b[0] - a[0]) * 0.6, a[1] + (b[1] - a[1]) * 0.6];
    cardPos.current['d:' + id] = c;
    over.push(meterAt(c, 'd', raw(sig), color, 'dm' + key, () => setPick({ kind: 'd', id, at: c }), Math.abs(a[1] - b[1]) < 0.5 ? 'b' : 'r')); };
  const D = '#c0392b', SCALE: Record<string, keyof Scenario> = { d_income: 'income_scale', d_covid: 'covid_scale', d_crisis: 'crisis_scale' };
  const firmIns = map.disturbances.filter(d => d.target === 'firms' && !(SCALE[d.id] && scenario[SCALE[d.id]] === 0));
  firmIns.forEach((d, i) => {  // the firms stand on their own (7 Dec 2026): always visible
    const r = R.firms, e = map.elements.find(x => x.name === (d as { element?: string }).element && x.agent === 'firms');
    const y = o.firms && e?.pins ? r.y + HEAD + inputPath('left', i, firmIns.length, map.layouts.firms.size as P, e.pins)[0][1] * S : r.y + HEAD + (r.h - HEAD) * (i + 1) / (firmIns.length + 1);
    wires.push(arrow([[r.x - 120, y], [r.x, y]], D, 'df' + d.id, 'd · ' + d.label)); wires.push(hit([[r.x - 120, y], [r.x, y]], 'df' + d.id, { kind: 'd', id: d.id, at: [r.x - 60, y] }, d.label + ': click to plot'));
    dMeter([[r.x - 120, y], [r.x, y]], d.id, 'df' + d.id);
  });
  // the Government (M. Mendel): a top-level player outside the Housing Market. Its subsidy is an input to the model (a
  // current source inside the households, no port pair and no government agent in the netlist), so it is drawn as a
  // disturbance arrow d, not as a bus (Jesse, 26 Nov 2026). A fiscal bus fits once taxes and subsidies form a port pair.
  // the households stand outside the Housing Market (7 Dec 2026): the subsidy passes left of it into the households
  const gov = R.gov, hh = R.households, hb = hh.y + hh.h, G0 = ctl?.p ?? {}, loopOn = (G0.gov_loop ?? 0) > 0, TAXC = '#7d5ba6', SUBC = '#4f74a8';   // SUBC: the subsidy (Jesse, 9 Dec 2026: 'not as red'; subsidies blue)
  // a port pair as two parallel rails (flow pf, return pq) with its e and f meters at both ends (marks)
  const pair = (pf: P[], pq: P[], color: string, flow: string, key: string, from: string, reverse = false, above = false) => {
    (above ? over : wires).push(line(pf, color, key + 'f'), line(pq, color, key + 'q', undefined, 1.2));   // above: into an opened block
    wires.push(hit(pf, key, { kind: 'flow', id: flow, at: pf[1] }, (flowOf(flow)?.label ?? flow) + ': click to plot'));
    flowDots(pf, flow, from, color, key + 'd'); flowDots(pq, flow, from, color, key + 'dq', true);
    over.push(marks(pf, pq, color, flow, key, reverse)); };
  // The Government (9 Dec 2026): closed, one tile: the subsidy into the households (d while the loop is open, u = the
  // controller's output when closed) and the income tax as a port pair. Open: its four sub-agents (geometry: govSub).
  // Signals dashed violet (measurement, decision), money solid: tax revenue into Finance, the subsidy out of Finance.
  const gs = o.gov ? Object.fromEntries(Object.entries(g.govSub).map(([k, r]) => [k.slice(2), { ...r, x: gov.x + r.x, y: gov.y + r.y }])) as Record<'cbs' | 'min' | 'tax', R & { label: string }> : null;
  const uSig = 'I(Bk_gov_sub)', uLab = loopOn ? 'u · subsidy (controller)' : 'd · subsidy';
  if (!gs) {
    const gx = gov.x + gov.w / 2, govPts: number[][] = [[gx, gov.y], [gx, hb]];
    wires.push(arrow(govPts, SUBC, 'dgov', uLab, 0.5, [gx - 6, (gov.y + hb) / 2]));
    wires.push(hit(govPts, 'dgov', { kind: 'd', id: 'd_gov', at: [gx, (gov.y + hb) / 2] }, 'Government subsidy: click to plot')); dMeter(govPts, 'd_gov', 'gov', SUBC);
    const xt = gx + 62; pair([[xt, hb], [xt, gov.y]], [[xt + LANE, hb], [xt + LANE, gov.y]], TAXC, 'income_tax', 'tax', 'households');
    pair([[xt + 30, hb], [xt + 30, gov.y]], [[xt + 30 + LANE, hb], [xt + 30 + LANE, gov.y]], TAXC, 'vat', 'vat', 'households');
  } else {
    const { cbs, min, tax } = gs, yl = cbs.y + 55, xu = hh.x + hh.w / 2, yTop = gov.y - 30;
    // measurement: CBS -> loop switch -> Σ (r - y) -> Housing ministry
    const sx = min.x - 34, swx = cbs.x + cbs.w + 50;
    over.push(<g key="gov-meas">{line([[cbs.x + cbs.w, yl], [swx - 15, yl]], SIG, 'gm1', '6 4', 1.8)}{line([[swx + 15, yl], [sx - 13, yl]], SIG, 'gm2', '6 4', 1.8)}
      <text x={cbs.x + cbs.w + 8} y={yl - 10} className="bus-label" fill={SIG}>y · price</text>
      <circle cx={sx} cy={yl} r={13} fill="#fff" stroke={SIG} strokeWidth={1.6}/><text x={sx - 4} y={yl + 4} fontSize={13} fill={SIG}>−</text>
      {arrow([[sx, yl - 58], [sx, yl - 13]], SIG, 'gsr')}<text x={sx} y={yl - 64} textAnchor="middle" className="bus-label" fill={SIG}>r = start price</text>
      {arrow([[sx + 13, yl], [min.x, yl]], SIG, 'gse')}</g>);
    if (ctl) over.push(fbSwitch(swx, yl + 30, loopOn, () => (ctl.setNow ?? ctl.set)('gov_loop', loopOn ? 0 : 1), 'govsw'));
    // decision: Housing ministry -> Tax administration (a signal), which pays the subsidy
    over.push(<g key="gov-dec">{arrow([[min.x + min.w, yl], [tax.x, yl]], SIG, 'gdec')}<text x={(min.x + min.w + tax.x) / 2} y={yl - 9} textAnchor="middle" className="bus-label" fill={SIG}>u · decision</text></g>);
    // the subsidy (money) out of the Tax administration, up into the households; the income tax (a port pair) into it
    const xf = tax.x + 50, uPts: number[][] = [[xf, tax.y], [xf, yTop], [xu, yTop], [xu, hb]];
    over.push(arrow(uPts, SUBC, 'dgov', uLab, 0.7)); wires.push(hit(uPts, 'dgov', { kind: 'd', id: 'd_gov', at: [xu, yTop] }, 'Government subsidy: click to plot')); dMeter(uPts, 'd_gov', 'gov', SUBC);
    const xt = tax.x + tax.w - 70, xh = hh.x + hh.w - 50, yt = gov.y - 64;
    pair([[xh, hb], [xh, yt], [xt, yt], [xt, tax.y]], [[xh + LANE, hb], [xh + LANE, yt + LANE], [xt + LANE, yt + LANE], [xt + LANE, tax.y]], TAXC, 'income_tax', 'tax', 'households', false, true);
    const xv = hh.x + hh.w - 22, xv2 = tax.x + tax.w - 26, yv = gov.y - 100;
    pair([[xv, hb], [xv, yv], [xv2, yv], [xv2, tax.y]], [[xv + LANE, hb], [xv + LANE, yv + LANE], [xv2 + LANE, yv + LANE], [xv2 + LANE, tax.y]], TAXC, 'vat', 'vat', 'households', false, true);
  }
  // the CBS's two inputs (Jesse, 9 Dec 2026: only while the CBS box is open; it combines construction payments and new
  // construction, as the main view's CBS): dashed signals from the Housing Market around the households' left side
  if (gs && o['g:cbs']) { const hm = R.hm, cb = gs.cbs, xl = hh.x - 40, ya = hm.y + Math.min(hm.h - 50, 140);
    const ins: [string, string, string, number, number, number][] = [['construction payments', 'I(Construction_cost)', 'cbsp', ya, xl, cb.x + cb.w / 3], ['new construction', 'I(Construction)', 'cbsn', ya + 18, xl + 16, cb.x + 2 * cb.w / 3]];
    ins.forEach(([label, sig, k, y0, xv, xc], i) => { const yh = gov.y - (i ? 16 : 34), pts: number[][] = [[hm.x, y0], [xv, y0], [xv, yh], [xc, yh], [xc, cb.y]];
      over.push(<g key={k}>{line(pts, SIG, k + 'l', '6 4', 1.8)}{arrow(pts.slice(-2), SIG, k + 'a')}</g>);
      over.push(<text key={k + 't'} textAnchor="middle" className="bus-label" fill={SIG} transform={`translate(${xv - 6} ${hb + 80 + i * 150}) rotate(-90)`}>{label}</text>);
      wires.push(hit(pts, k, { kind: 'cbs', id: 'cbs', at: [xv, (hb + gov.y) / 2] }, `${label[0].toUpperCase() + label.slice(1)} into the CBS (${sig}): click to plot`)); }); }
  // Securities (9 Dec 2026, multiport): two port pairs on the households' node, beside their savings: securities bought
  // (households -> market) and the return (market -> households). Each pair down from the households, left above the
  // blocks, down into the market.
  if (secOn) { const st = g.fmSub.sec, sm: R = o.sec ? { x: R.sec.x + st.x, y: R.sec.y + st.y, w: st.w, h: st.h } : R.sec, H1 = R.sec.y - 70, H2 = R.sec.y - 40;
    const route = (xs: number, yl: number, xc: number): [P[], P[]] => [[[xs, hb], [xs, yl], [xc, yl], [xc, sm.y]], [[xs + LANE, hb], [xs + LANE, yl + LANE], [xc + LANE, yl + LANE], [xc + LANE, sm.y]]];
    if (o.sec && o['f:sec']) {
      // the breadboard open (9 Dec 2026, Jesse: 'line the breadboard up'): each pair ends on its terminal on the breadboard's
      // left edge (BankBoards.SecBoard: viewBox 1300 x 920, flow rails at y 170 and 650, returns 24 below, terminals at x 20).
      // Securities bought starts right and runs inside (to the upper terminal), the return starts left and runs outside.
      const bw = sm.w - 16, bh = sm.h - HEAD - 14, k = Math.min(bw / 1300, bh / 920), ox = sm.x + 8 + (bw - 1300 * k) / 2, oy = sm.y + HEAD + 6 + (bh - 920 * k) / 2;
      const X = (x: number) => ox + x * k, Y = (y: number) => oy + y * k;
      const term = (xs: number, yl: number, xv: number, yT: number): [P[], P[]] => [[[xs, hb], [xs, yl], [xv, yl], [xv, Y(yT)], [X(20), Y(yT)]],
        [[xs - LANE, hb], [xs - LANE, yl - LANE], [xv - LANE, yl - LANE], [xv - LANE, Y(yT + 24)], [X(20), Y(yT + 24)]]];
      const [a1, a2] = term(hh.x + 80, H2, sm.x - 24, 170), [b1, b2] = term(hh.x + 30, H1 - 34, sm.x - 56, 650);
      pair(a1, a2, SECC, 'sec_buy', 'secb', 'households', false, true); pair(b1, b2, SECC, 'sec_return', 'secr', 'households', true, true);
    } else {
      const [a1, a2] = route(hh.x + 30, H1 - 34, sm.x + sm.w * 0.3), [b1, b2] = route(hh.x + 80, H2, sm.x + sm.w * 0.65);
      pair(a1, a2, SECC, 'sec_buy', 'secb', 'households', false, !!o.sec); pair(b1, b2, SECC, 'sec_return', 'secr', 'households', true, !!o.sec); } }
  // Borrowing capacity (7 Dec 2026, Jesse: 'make it very visible'): the households' income and the owner-occupier subsidy
  // set what they can borrow (netlist element B§Borrowing_capacity); My Bank's new mortgage lending reads it. A signal,
  // not money: dashed violet, from the households and the Government into My Bank, with its value at the cursor.
  if (raw('I(Borrowing_capacity)') != null) { const capV = raw('I(Borrowing_capacity)'), hh2 = R.households, gv = R.gov, yb = gv.y + gv.h / 2, x0 = gv.x + gv.w, xh = hh2.x + hh2.w - 24;
    const into: number[][] = yb > B.y + 20 && yb < B.y + B.h - 20 ? [[x0, yb], [B.x, yb]] : [[x0, yb], [B.x + 20, yb], [B.x + 20, B.y + B.h]];
    const label = `borrowing capacity ${capV == null ? '–' : (100 * capV).toFixed(0)} (start 100): income + subsidy`;
    over.push(<g key="cap" opacity={0.95}>{line([[xh, hh2.y + hh2.h], [xh, yb]], SIG, 'cap-h', '5 3', 2)}{arrow(into, SIG, 'cap-a')}
      <text x={x0 + 12} y={yb - 9} fill={SIG} fontSize={13} fontWeight={700} style={{ paintOrder: 'stroke', stroke: '#fafbf7', strokeWidth: 3 }}>{label}</text></g>);
    wires.push(hit(into, 'cap', { kind: 'cap', id: 'cap', at: into[1] as P }, 'Borrowing capacity: click to plot'));
    const mp: P = [(into[0][0] + into[1][0]) / 2, yb];
    over.push(meterAt(mp, 'c', capV == null ? null : 100 * capV, SIG, 'cap-m', () => setPick({ kind: 'cap', id: 'cap', at: mp }), 'b')); }
  // the other banks' shock (deposits withdrawn, premium up) into the bank, from above
  // the financial crisis comes from the Financial sector (other banks withdraw deposits, cut credit)
  // the financial crisis (Jesse): from outside into the Financial sector; it reaches the bank through the interbank link
  if (crisisOn) { const tgt = fs, fx = tgt.x + tgt.w / 2, pts = [[fx, fs.y - 110], [fx, tgt.y]];  // open: into Other banks (only while the crisis is on)
    wires.push(arrow(pts, D, 'dob', 'd · financial crisis', 0.4)); wires.push(hit(pts, 'dob', { kind: 'd', id: 'd_others', at: [fx, fs.y - 50] }, 'Financial crisis at other banks: deposits withdrawn, premium up: click to plot')); dMeter(pts, 'd_others', 'ob'); }
  // ---- SOT: the regulatory rate shock enters the Financial sector (the market rate is set outside the model)
  const sotName = sot && sotRep ? sotRep.rows.find(x => x.scenario === sot)?.name ?? sot : '';
  const yc: R = { x: cbk.x + 20, y: cbk.y + HEAD + 64, w: cbk.w - 40, h: 250 };
  if (sotName) {
    // the shock moves the market rates (the yield curve, set outside the model); from there it reaches My Bank over the
    // interbank bus (its effort e is the interbank rate) and through My Bank's own rates (Jesse: no separate line)
    const xr = Math.max(fs.x + fs.w, cbk.x + cbk.w) + 80, ty = o.cb ? yc.y + 50 : cbk.y + cbk.h / 2, tx = o.cb ? yc.x + yc.w : cbk.x + cbk.w, pts = [[xr, fs.y - 150], [xr, fs.y - 50], [xr, ty], [tx, ty]];
    wires.push(arrow(pts, D, 'dsot', 'd · rate shock: ' + sotName, 0));
    wires.push(hit(pts, 'dsot', { kind: 'shock', id: sot, at: [xr, fs.y - 40] }, 'Rate shock: click for its pattern over the maturities'));
  }
  // no regulatory-thresholds line to the ALCO (Jesse, 27 Nov 2026: removed); the thresholds stay in the Metrics statement
  // ---- inside the bank
  let inside: ReactNode = null;
  if (g.inner) {
    const { bs, ops, tre, opsOpen, treOpen, circ, t: T } = g.inner, G = SIG, PU = SIG, bankFlows = Object.keys(map.layouts.bank.ports);
    // the bank's ports into Operations (onto the breadboard's own terminals when it is open; the division's edge when closed)
    for (const f of bankFlows) {
      const t = terminal(map, g, o, 'bank', f), col = BUSES.find(b => (b.flows as readonly string[]).includes(f))!.color;
      const into = (p: P): P => t.side === 'L' ? [circ ? circ.x : bs.x, p[1]] : [p[0], circ ? circ.y + circ.h : bs.y + bs.h];
      const W2 = circ ? over : wires; W2.push(line([t.p, into(t.p)], col, 'in' + f)); W2.push(line([t.q, into(t.q)], col, 'iq' + f));
      ledDots([t.p, into(t.p)], f, false, col, 'in' + f, false); ledDots([t.q, into(t.q)], f, false, col, 'iq' + f, false, true);
    }
    // the interbank bus enters on the bank's right edge and runs underneath the other blocks into Operations
    { const t = terminal(map, g, o, 'bank', 'loan_interest'), x = t.p[0] + 120, bot = circ ? circ.y + circ.h : bs.y + bs.h;
      const v = -norm('Ledger:cf_ib_loans'), p1 = [[B.x + B.w, ibY], [x, ibY], [x, bot]], p2 = [[B.x + B.w, ibY + LANE], [x - LANE, ibY + LANE], [x - LANE, bot]];
      wires.push(line(p1, IB, 'in-ib')); wires.push(line(p2, IB, 'iq-ib'));
      dots.push({ key: 'in-ib', pts: p1, v, color: IB }, { key: 'iq-ib', pts: p2, v: -v, color: IB });
      // the interest pair is a power port (e and f), so it ends in the bank's circuit like the loans pair (the interest is
      // paid out of Operations). Treasury only READS its effort: an effort sensor (V) across the pair gives the signal
      // "risk-free curve" to the ALM desk (Jesse, 27 Nov 2026: a port cannot turn into a signal)
      const T2 = g.inner.t, xs = T2 ? (o.desk ? T2.desk.x + 8 + 1250 * (T2.desk.w - 16) / DESK_VB[0] : T2.desk.x + T2.desk.w - 40) : tre.x + tre.w - 60, x2 = x + 34, vi = -norm('Ledger:ib_interest');
      const q1 = [[B.x + B.w, ibY2], [x2, ibY2], [x2, bot]], q2 = [[B.x + B.w, ibY2 + LANE], [x2 - LANE, ibY2 + LANE], [x2 - LANE, bot]];
      wires.push(line(q1, IB, 'in-ibi')); wires.push(line(q2, IB, 'iq-ibi'));
      dots.push({ key: 'in-ibi', pts: q1, v: vi, color: IB }, { key: 'iq-ibi', pts: q2, v: -vi, color: IB });
      const sy = ibY2 + LANE / 2;
      over.push(<g key="ib-sensor"><title>Treasury reads the risk-free curve at the interbank port (no flow through it)</title>
        <circle cx={xs} cy={sy} r={4} fill={SIG}/></g>);  {/* a tap on the rail (Jesse, 2 Dec 2026: the 'V' meant nothing) */}
      if (T2) over.push(arrow([[xs, sy - 9], [xs, T2.desk.y + T2.desk.h]], SIG, 'sig-rfr', 'risk-free curve → FTP per maturity', 0.5));
      else over.push(arrow([[xs, sy - 9], [xs, tre.y + tre.h]], SIG, 'sig-rfr', 'risk-free curve', 0.5)); }
    const tv = (k: string) => readTrace(result, k)?.[at];
    const nii = (ctl?.p.desk_nii ?? 0) > 0;  // My Bank's desk steers on net interest income (4 Dec 2026)
    let parts: ReactNode = null;
    if (!T) {
      // Treasury closed: its signals at the division's edge (CEO in, Operations' stocks and flows in, the rates u out)
      const yx = tre.y + 60; wires.push(arrow([[bs.x + bs.w, yx], [tre.x, yx]], G, 'x', 'stocks · flows', 0.5));
      ['u₁ mortgage rate', 'u₂ savings rate', 'u₃ loan rate'].forEach((name, i) => { const y = tre.y + 120 + 40 * i; over.push(arrow([[tre.x, y], [circ ? circ.x + circ.w : bs.x + bs.w, y]], PU, 'u' + i, name, 0.5)); });
    } else {
      const { acc, alco, sum, desk: dk, sub, accF, almF } = T;
      // the breadboard's stocks and flows are read by Accounting; Accounting reports y to Σ
      { const ya = sub ? acc.y + HEAD + 30 : acc.y + 55;
        if (sub) {
          // stocks -> balance sheet, rates and flows -> income statement, the home value (LTV, DNB mortgage risk weight) -> metrics
          over.push(arrow([[bs.x + bs.w, ya], [sub.bal.x + 40, ya], [sub.bal.x + 40, sub.bal.y]], G, 'x', 'stocks', 0));
          const yf = acc.y + HEAD + 44; over.push(arrow([[bs.x + bs.w, yf], [sub.inc.x + 40, yf], [sub.inc.x + 40, sub.inc.y]], G, 'xf', 'rates · flows', 0));
          const yl = acc.y + acc.h + 26, ys = bs.y + bs.h - 20, kx = sub.key.x + sub.key.w / 2, xg = acc.x - 40;
          over.push(arrow([[bs.x + bs.w, ys], [xg, ys], [xg, yl], [kx, yl], [kx, sub.key.y + sub.key.h]], G, 'xl', 'home value (LTV)', 0.62));
        }
        else wires.push(arrow([[bs.x + bs.w, ya], [acc.x, ya]], G, 'x', 'stocks · flows', 0.5)); }
      { const k = sub?.key, yy = k ? k.y + Math.min(k.h / 2, 45) : acc.y + 55, xm = alco.x - 45;
        (k ? over : wires).push(arrow([[k ? k.x + k.w : acc.x + acc.w, yy], [xm, yy], [xm, sum[1]], [sum[0] - 17, sum[1]]], G, 'y', nii ? 'y NII · Tier 1 · NSFR' : 'y₁ Tier 1 · y₂ NSFR', 0.15)); }
      // inside Accounting: retained profit into equity on the balance sheet, balance-sheet items and net profit into the metrics
      if (sub) {
        const { inc, cf, bal, key } = sub;
        { const yi = inc.y + inc.h - 16, xl = inc.x - 22, yc = cf.y + 30, ym = (yi + yc) / 2;
          over.push(arrow([[inc.x, yi], [xl, yi], [xl, yc], [cf.x, yc]], G, 's-cfnp'));
          over.push(<text key="s-cfnp-t" className="bus-label" fill={G} textAnchor="middle" transform={`translate(${xl - 6} ${ym}) rotate(-90)`}>net profit</text>); }
        { const xb = bal.x + 40, yc = cf.y + 46; over.push(arrow([[xb, bal.y + bal.h], [xb, yc], [cf.x + cf.w, yc]], G, 's-cfst', 'changes in stocks', 0.5)); }
        { const ey = inc.y + 60, mx = bal.x - 50; over.push(arrow([[inc.x + inc.w, ey], [mx, ey], [mx, bal.y + 60], [bal.x, bal.y + 60]], G, 's-ret', 'retained profit → equity', 0)); }
        const items = KEY_INPUTS.filter(([id]) => id !== 'net_profit');
        if (o.bal && o.key) items.forEach(([id, name], i) => { const y = bal.y + HEAD + 24 + i * 30; over.push(arrow([[bal.x + bal.w, y], [key.x, y]], G, 's-' + id, name)); });
        else over.push(arrow([[bal.x + bal.w, bal.y + HEAD + 10], [key.x, bal.y + HEAD + 10]], G, 's-items', 'balance-sheet items'));
        { const x1 = inc.x + inc.w - 40, ly = inc.y - 16, kx = key.x - 14, ky = key.y + key.h - 10;
          over.push(arrow([[x1, inc.y], [x1, ly], [kx, ly], [kx, ky], [key.x, ky]], G, 's-np', 'net profit', 0.3)); }
      }
      wires.push(arrow([[sum[0], alco.y + alco.h], [sum[0], sum[1] - 17]], SIG, 'r', nii ? 'r NII target · floors' : 'r₁, r₂'));
      if (T.port) { const pt = T.port, yo = pt.y + 46, xm = pt.x + pt.w / 2;
        // Operations' mortgage book (the vintage ladder runs in the netlist) into the box; the book's coupon into Accounting
        over.push(arrow([[bs.x + bs.w, yo], [pt.x, yo]], G, 'x-port', 'mortgage vintages · prepayments', 0.5));
        over.push(arrow([[xm, pt.y], [xm, accF.y + accF.h - 20]], G, 'port-acc', 'book coupon → interest income', 0.5)); }
      const dt = (q: P): P => { const k = (dk.w - 16) / DESK_VB[0]; return [dk.x + 8 + q[0] * k, dk.y + HEAD + 6 + q[1] * k]; };
      const fbMe = ctl?.alm ?? true, ec = fbMe ? SIG : FB_OFF;
      if (o.desk && nii) {   // the NII desk: one error, into its NII loop (11 Dec 2026)
        const e1 = dt(DESK_T.e1), ly = dk.y - 28;
        over.push(arrow([[sum[0], sum[1] + 17], [sum[0], ly], [dk.x - 30, ly], [dk.x - 30, e1[1]], e1], ec, 'e1', 'e NII', 0.5));
      } else if (o.desk) {
        const [e2, e1] = [dt(DESK_T.e2), dt(DESK_T.e1)], ly = dk.y - 28;
        over.push(arrow([[sum[0], sum[1] + 17], [sum[0], ly], [dk.x - 30, ly], [dk.x - 30, e2[1]], e2], ec, 'e2', 'e₂ NSFR', 0.6));
        over.push(arrow([[dk.x - 30, e2[1]], [dk.x - 30, e1[1]], e1], ec, 'e1', 'e₁ Tier 1', 0.5));
      } else over.push(arrow([[sum[0], sum[1] + 17], [sum[0], dk.y]], ec, 'e', nii ? 'e NII' : 'e₁, e₂', 0.85));
      over.push(fbSwitch(sum[0], sum[1] + 35, fbMe, ctl ? () => ctl.setAlm(!ctl.alm) : undefined, 'fb-me'));
      // u: the desk's rates into the bank's rate sources (B§Mortgage_rate_ALM and B2 on the breadboard)
      const el = (name: string): P | null => { const e = map.elements.find(x => x.agent === 'bank' && x.name === name); if (!circ || !e?.pins) return null;
        const cx = e.pins.reduce((s, p) => s + p[0], 0) / e.pins.length, cy = e.pins.reduce((s, p) => s + p[1], 0) / e.pins.length; return [circ.x + cx * g.cs, circ.y + cy * g.cs]; };
      // three rates by maturity (Jesse): u1 mortgages (30-year point), u2 savings (overnight), u3 firm loans (10-year point, into B5)
      const uT = [el('B§Mortgage_rate_ALM') ?? [bs.x + bs.w, bs.y + bs.h - 110] as P, el('B2') ?? [bs.x + bs.w, bs.y + bs.h - 60] as P, el('B5') ?? [bs.x + bs.w, bs.y + bs.h - 15] as P];
      const deskBB = o.desk;  // the breadboard's terminals (both desk modes, 11 Dec 2026)
      ['u₁ mortgage rate', 'u₂ savings rate', 'u₃ loan rate'].forEach((name, i) => {
        const uy = dk.y + 45 + 30 * i, mx = acc.x + acc.w + 40 + 25 * i, t = uT[i], top = Math.min(bs.y, acc.y) - 20 - 18 * i, dx = bs.x + bs.w + 40 + 20 * i;
        const head: number[][] = deskBB ? (() => { const u = dt(i === 2 ? DESK_T.u3 : i ? DESK_T.u2 : DESK_T.u1), rx = dk.x + dk.w + 30 + 22 * i; return [u, [rx, u[1]], [rx, top]]; })() : [[dk.x, uy], [mx, uy], [mx, top]];
        const straight = !circ && !sub && !deskBB && uy > bs.y + HEAD && uy < bs.y + bs.h;
        const yt = accF.y + accF.h + 30 + 25 * i, mx2 = acc.x + acc.w + 60 + 25 * i;
        // both divisions open (Jesse, 26 Nov 2026): below Accounting and the desk, across to the gap between the divisions,
        // then up into the rate source (no lines over the Treasury header or the Accounting label)
        const yb = Math.max(accF.y + accF.h, T.port ? T.port.y + T.port.h : 0, dk.y + dk.h) + 30 + 22 * i, colX = ops.x + ops.w + 55 + 26 * i, tgt: P = circ ? t : [bs.x + bs.w, bs.y + bs.h - 110 + 50 * i];
        const out = deskBB ? [head[0], head[1], [head[1][0], yb]] : [[dk.x, uy], [dk.x - 30 - 22 * i, uy], [dk.x - 30 - 22 * i, yb]];
        const yc2 = circ ? circ.y - 4 - 12 * i : 0;  // just above the circuit, inside Operations
        const both = circ ? [...out, [colX, yb], [colX, yc2], [tgt[0], yc2], [tgt[0], tgt[1] - 22]] : [...out, [colX, yb], [colX, tgt[1]], tgt];
        // Operations closed (30 Nov 2026): the same way under the desk, then up into Operations' right edge (as the competitor's)
        // fewer turns (Jesse, 2 Dec 2026): desk closed, straight left from the desk, one riser in the gap, into Operations;
        // only when the Mortgage portfolio box is in the way the line passes under it
        const pb = T.port ? T.port.y + T.port.h + 24 + 22 * i : -1e9, ys = uy > pb || !T.port || uy < T.port.y - 10 ? uy : pb, opsY = ops.y + HEAD + 60 + 40 * i;
        const cx = ops.x + ops.w + 55 + 26 * (2 - i);  // risers in reverse order: the three lines never cross
        const simple = ys === uy ? [[dk.x, uy], [cx, uy], [cx, opsY], [ops.x + ops.w, opsY]] : [[dk.x, uy], [dk.x - 30 - 22 * (2 - i), uy], [dk.x - 30 - 22 * (2 - i), ys], [cx, ys], [cx, opsY], [ops.x + ops.w, opsY]];
        const pts = !opsOpen ? (deskBB ? [...out, [colX, yb], [colX, opsY], [ops.x + ops.w, opsY]] : simple) : both;
        const labAt: P | undefined = pts === both ? [colX, Math.min(yb - 60, (T.port ? T.port.y + 46 : yc2) + 75)] : undefined;  // along the riser, under the portfolio arrow (7 Dec 2026: the names overlapped)
        over.push(arrow(pts, PU, 'u' + i, name, pts === simple ? (ys === uy ? 0.12 : 0.3) : 0.5, labAt));  // simple route: the name on the long run from the desk
      });
      parts = <>
        {/* no Accounting & Reporting frame; ALM is a box (Jesse, 27 Nov 2026) */}<Block r={almF} label="ALM" tone="bank-l2 bus-alm" z={0}/>
        <Block r={acc} label="Accounting" tone="bank-l2" open={o.acc} toggle={() => set('acc')} z={1} info="3 statements · metrics" extra={compOn ? <CmpBtn on={!!o.cmp} toggle={() => set('cmp')}/> : undefined}/>
        {sub && STMT.map(([k, label, gid]) => <Block key={k} r={sub[k]} label={label} tone="bank-l3 bus-stmt" open={o[k]} toggle={() => set(k)} z={o[k] ? 5 : 3} info={tileValue(k)}>  {/* open: above the wires, so a dragged plot card stays on top */}
          {o[k] && <FitBody k={k} onH={fitH} style={{ position: 'absolute', left: 6, right: 6, top: HEAD + 4, bottom: 6 }}>
            <AtContext.Provider value={{ result, at }}><BankStatements key={`${gid}-${tourKey ?? 0}`} only={gid} compare={!!o.cmp && compOn} autoPlots={autoPlots?.[k]}/></AtContext.Provider></FitBody>}
          {o[k] && <div className="bus-grip nodrag nopan" role="separator" aria-label={`Resize ${label}`} title="Drag to make the box bigger or smaller (double-click: original size)"
            onDoubleClick={e => { e.stopPropagation(); resize(k, null); }}
            onPointerDown={e => { e.stopPropagation(); e.preventDefault(); const el = e.currentTarget, z = rf.getZoom(), x0 = e.clientX, y0 = e.clientY, s0 = sub[k]; el.setPointerCapture(e.pointerId);
              const move = (ev: PointerEvent) => resize(k, [Math.max(240, s0.w + (ev.clientX - x0) / z), Math.max(HEAD + 120, s0.h + (ev.clientY - y0) / z)]);
              const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
              el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); }}/>}
        </Block>)}
        <Block r={alco} label="ALCO" tone="bank-l2 bus-ceo-block" open={!!o.alco} toggle={() => set('alco')} z={4} info={nii ? 'NII target · Tier 1, NSFR floors' : 'targets: Tier 1 · NSFR'}>{o.alco && ctl && <AlcoBody who="me" ctl={ctl} result={result}/>}</Block>
        {T.port && <Block r={T.port} label="Mortgage portfolio" tone="bank-l2 bus-port" open={!!o.port} toggle={() => set('port')} z={o.port ? 5 : 2} info={portInfo()}>
          {o.port && <div className="bus-port-body nowheel" style={{ position: 'absolute', left: 8, right: 8, top: HEAD + 4, bottom: 8 }}><PortBody result={result} at={at}/></div>}
        </Block>}
        <div className="map-node summing" style={{ position: 'absolute', left: sum[0] - 17, top: sum[1] - 17, width: 34, height: 34, zIndex: 2 }}/>
        <Block r={dk} label={fbMe ? 'ALM Desk' : 'ALM Desk · open loop'} tone={'bank-l2' + (fbMe ? '' : ' desk-open')} open={o.desk} toggle={() => set('desk')} info={nii ? 'PI on NII · floor overrides' : 'PI on FTP · PI on spread'}>
          {o.desk && <div className="bus-breadboard" style={{ position: 'absolute', left: 8, right: 8, top: HEAD + 6, bottom: 8 }}><AtContext.Provider value={{ result, at }}>{desk}</AtContext.Provider></div>}   {/* 11 Dec 2026: the NII desk is a breadboard too (DeskBoard, NII mode) */}
        </Block>
      </>;
    }
    // the sub-units of Banking Operations tag their ports (classic back-office units: loans, deposits, payments)
    // Banking Operations' sub-units (classic back-office units; the full org chart is still to be decided with M. Mendel)
    if (opsOpen) over.push(<text key="tg" x={ops.x + 16} y={ops.y + HEAD + 22} className="bus-unit-tag">loan operations · deposit operations · payments & settlement</text>);
    inside = <>
      <Block r={ops} label="Banking Operations" tone="bank-l1" open={opsOpen} toggle={() => set('bops')} z={1} info="loan · deposit · payment operations">
        {circ && <div className="bus-circuit" style={{ position: 'absolute', left: circ.x - ops.x, top: circ.y - ops.y, width: circ.w, height: circ.h }}><AgentCircuit map={map} agent="bank" scenario={scenario} selection={NONE} pick={() => {}} outside/></div>}
      </Block>
      <Block r={tre} label="Treasury" tone="bank-l1" open={treOpen} toggle={() => set('tre')} z={treOpen ? 0 : 1} info="Accounting & Reporting · ALCO · ALM Desk"/>
      {parts}
    </>;
  }
  // ---- inside the competitor (27 Nov 2026): the same blocks as My Bank, its keys prefixed 'c:'. Operations opens into its
  // breadboard (capacitors and their sources), the ALM Desk into its op-amp breadboard: exact copies of its netlist terms.
  let compInside: ReactNode = null;
  if (g.cin && compOn && result.ledger_comp) {
    const { ops, tre, t: T } = g.cin, LC = (k: string, i = at) => readTrace(result, 'LedgerC:' + k)?.[i] ?? null, tv = (k: string) => readTrace(result, k)?.[at] ?? null;
    const t1 = LC('tier1'), ref = tv('Comp_target_t1') ?? (cinfo && cinfo.target > 0 ? cinfo.target : LC('tier1', 0));
    const d30 = tv('I(Bk_ftp30)') != null && tv('I(Bk_ftp)') != null ? tv('I(Bk_ftp30)')! - tv('I(Bk_ftp)')! : null;
    const VB: P = [2700, 860], opsBB = o['c:bops'] ? { x: ops.x + 10, y: ops.y + HEAD + 10, w: ops.w - 20, h: (ops.w - 20) * VB[1] / VB[0] } : null;
    let parts: ReactNode = null;
    if (!T) {
      wires.push(arrow([[ops.x + ops.w, tre.y + 60], [tre.x, tre.y + 60]], SIG, 'c-x', 'stocks · flows', 0.5));
      ['u₁ᶜ mortgage rate', 'u₂ᶜ savings rate', 'u₃ᶜ loan rate'].forEach((nm, i) => { const y = tre.y + 110 + 36 * i; over.push(arrow([[tre.x, y], [ops.x + ops.w, y]], SIG, 'c-u' + i, nm, 0.5)); });
    } else {
      const { acc, sub, alco, sum, desk: dk, accF, almF } = T, cpt = T.port!;
      { const yo = cpt.y + 46, xm = cpt.x + cpt.w / 2;  // its mortgage portfolio (its own ladder, 2 Dec 2026)
        over.push(arrow([[ops.x + ops.w, yo], [cpt.x, yo]], SIG, 'c-port', 'mortgage vintages · prepayments', 0.5));
        over.push(arrow([[xm, cpt.y], [xm, accF.y + accF.h - 20]], SIG, 'c-port-acc', 'book coupon → interest income', 0.5)); }
      const ya = sub ? acc.y + HEAD + 30 : acc.y + 55;
      if (sub) over.push(arrow([[ops.x + ops.w, ya], [sub.bal.x + 40, ya], [sub.bal.x + 40, sub.bal.y]], SIG, 'c-x', 'stocks · flows', 0));
      else wires.push(arrow([[ops.x + ops.w, ya], [acc.x, ya]], SIG, 'c-x', 'stocks · flows', 0.5));
      { const k = sub?.key, yy = k ? k.y + Math.min(k.h / 2, 45) : acc.y + 55, xm = alco.x - 45;
        (k ? over : wires).push(arrow([[k ? k.x + k.w : acc.x + acc.w, yy], [xm, yy], [xm, sum[1]], [sum[0] - 17, sum[1]]], SIG, 'c-y', (ctl?.p.comp_desk_nii ?? 0) > 0 ? 'y NII' : 'y Tier 1', 0.15)); }
      wires.push(arrow([[sum[0], alco.y + alco.h], [sum[0], sum[1] - 17]], SIG, 'c-r', (ctl?.p.comp_desk_nii ?? 0) > 0 ? 'r NII target' : 'r Tier 1 target'));
      const dt = (q: P): P => { const k = (dk.w - 16) / CDESK_VB[0]; return [dk.x + 8 + q[0] * k, dk.y + HEAD + 6 + q[1] * k]; };
      const fbC = ctl ? (ctl.p.comp_desk ?? 1) > 0 : (cinfo?.desk ?? true), ec = fbC ? SIG : FB_OFF;
      if (o['c:desk']) { const e = dt(CDESK_T.e), ly = dk.y - 28; over.push(arrow([[sum[0], sum[1] + 17], [sum[0], ly], [dk.x - 30, ly], [dk.x - 30, e[1]], e], ec, 'c-e', (ctl?.p.comp_desk_nii ?? 0) > 0 ? 'e NII' : 'e Tier 1', 0.6)); }
      else over.push(arrow([[sum[0], sum[1] + 17], [sum[0], dk.y]], ec, 'c-e', 'e', 0.85));
      over.push(fbSwitch(sum[0], sum[1] + 35, fbC, ctl ? () => ctl.set('comp_desk', fbC ? 0 : 1) : undefined, 'fb-c'));
      ['u₁ᶜ mortgage rate', 'u₂ᶜ savings rate', 'u₃ᶜ loan rate'].forEach((nm, i) => {
        const yb = Math.max(accF.y + accF.h, cpt.y + cpt.h, dk.y + dk.h) + 30 + 22 * i, colX = ops.x + ops.w + 55 + 26 * i, ty = ops.y + HEAD + 60 + 40 * i;
        const start = o['c:desk'] ? (() => { const u = dt(i === 2 ? CDESK_T.u3 : i ? CDESK_T.u2 : CDESK_T.u1), rx = dk.x + dk.w + 30 + 22 * i; return [u, [rx, u[1]], [rx, yb]]; })()
          : [[dk.x, dk.y + 45 + 30 * i], [dk.x - 30 - 22 * i, dk.y + 45 + 30 * i], [dk.x - 30 - 22 * i, yb]];
        over.push(arrow([...start, [colX, yb], [colX, ty], [ops.x + ops.w, ty]], SIG, 'c-u' + i, nm, 0.5)); });
      const K = { desk: cinfo?.desk ?? true, target: ref ?? 0, Kp: cinfo?.Kp ?? 0.5, Ki: cinfo?.Ki ?? 0.5, rm0: LC('rate', 0) != null ? LC('rate', 0)! + (cinfo?.gap ?? 0) : 3.7, gap: cinfo?.gap ?? 0, rmStep: cinfo?.rmStep ?? 0, rsStep: cinfo?.rsStep ?? 0, rfStep: ctl?.p.comp_rf_pp ?? 0, stepYear: cinfo?.stepYear ?? 3, Kp_ftp: ctl?.p.Kp_ftp_c, Ki_ftp: ctl?.p.Ki_ftp_c, nii: (ctl?.p.comp_desk_nii ?? 0) > 0, Kp_nii: ctl?.p.Kp_nii_c, Ki_nii: ctl?.p.Ki_nii_c };
      const f0c = readTrace(result, 'I(Bk_ftpc)')?.[0] ?? null, dftp = tv('I(Bk_ftpc)') != null && f0c != null ? tv('I(Bk_ftpc)')! - f0c : null;  // its FTP − its start FTP, in pp (11 Dec 2026: FTP₀ now 2.66%)
      const scV = tv('I(Bk_sc_nii)') != null ? 100 * tv('I(Bk_sc_nii)')! : null;   // its NII margin s_c (%; 0 with the Tier 1 / NSFR desk)
      const piV = LC('rate') != null && d30 != null ? LC('rate')! - (K.rm0 - K.gap) - d30 - (dftp ?? 0) - (scV ?? 0) / 2 - (result.year[at] >= result.year[0] + K.stepYear ? K.rmStep : 0) : null;
      const d10 = tv('I(Bk_ftp10)') != null && tv('I(Bk_ftp)') != null ? tv('I(Bk_ftp10)')! - tv('I(Bk_ftp)')! : null;
      const dv = { dftp, e2: tv('I(Bk_nsfrc_err)') != null ? tv('I(Bk_nsfrc_err)')! : null, t1, d10, u3: LC('frate'), e: ref != null && t1 != null ? ref - t1 : null, pi: piV, d30, u1: LC('rate'), u2: LC('srate'), myRs: tv('I(Bk_rs)'), ftp: tv('I(Bk_ftpc)'), ftp0: f0c, s0: readTrace(result, 'I(Bk_s)')?.[0] ?? null, sc: scV, nref: tv('Comp_target_nii'), nii: tv('LedgerC:nii'), t1Short: tv('I(Bk_t1c_short)'), nsfrShort: tv('I(Bk_nsfrc_short)') };
      parts = <>
        <Block r={almF} label="ALM" tone="bank-l2 bus-alm" z={0}/>
        <Block r={cpt} label="Mortgage portfolio" tone="bank-l2 bus-port" open={!!o['c:port']} toggle={() => set('c:port')} z={o['c:port'] ? 5 : 2}>
          {o['c:port'] && <div className="bus-port-body nowheel" style={{ position: 'absolute', left: 8, right: 8, top: HEAD + 4, bottom: 8 }}><PortBody result={result} at={at} comp/></div>}</Block>
        <Block r={acc} label="Accounting" tone="bank-l2" open={o['c:acc']} toggle={() => set('c:acc')} z={1} extra={<CmpBtn on={!!o.cmp} toggle={() => set('cmp')}/>}/>
        {sub && STMT.map(([k, label, gid]) => <Block key={k} r={sub[k]} label={label} tone="bank-l3 bus-stmt" open={o['c:' + k]} toggle={() => set('c:' + k)} z={o['c:' + k] ? 5 : 3} info={tileValue(k, true)}>
          {o['c:' + k] && <FitBody k={'c:' + k} onH={fitH} style={{ position: 'absolute', left: 6, right: 6, top: HEAD + 4, bottom: 6 }}>
            <AtContext.Provider value={{ result, at }}><BankStatements key={`c-${gid}-${tourKey ?? 0}`} only={gid} comp compare={!!o.cmp} autoPlots={autoPlots?.['c:' + k]}/></AtContext.Provider></FitBody>}
          {o['c:' + k] && <div className="bus-grip nodrag nopan" role="separator" aria-label={`Resize competitor ${label}`} title="Drag to make the box bigger or smaller (double-click: original size)"
            onDoubleClick={e => { e.stopPropagation(); resize('c:' + k, null); }}
            onPointerDown={e => { e.stopPropagation(); e.preventDefault(); const el = e.currentTarget, z = rf.getZoom(), x0 = e.clientX, y0 = e.clientY, s0 = sub[k]; el.setPointerCapture(e.pointerId);
              const move = (ev: PointerEvent) => resize('c:' + k, [Math.max(240, s0.w + (ev.clientX - x0) / z), Math.max(HEAD + 120, s0.h + (ev.clientY - y0) / z)]);
              const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
              el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); }}/>}
        </Block>)}
        <Block r={alco} label="ALCO" tone="bank-l2 bus-ceo-block" open={!!o['c:alco']} toggle={() => set('c:alco')} z={4} info="target: Tier 1">{o['c:alco'] && ctl && <AlcoBody who="comp" ctl={ctl} result={result}/>}</Block>
        <div className="map-node summing" style={{ position: 'absolute', left: sum[0] - 17, top: sum[1] - 17, width: 34, height: 34, zIndex: 2 }}/>
        <Block r={dk} label={fbC ? 'ALM Desk' : 'ALM Desk · open loop'} tone={'bank-l2' + (fbC ? '' : ' desk-open')} open={o['c:desk']} toggle={() => set('c:desk')}>
          {o['c:desk'] && <div className="bus-breadboard" style={{ position: 'absolute', left: 8, right: 8, top: HEAD + 6, bottom: 8 }}><CompDeskBoard K={K} v={dv}/></div>}
        </Block>
      </>;
    }
    compInside = <>
      <Block r={ops} label="Banking Operations" tone="bank-l1" open={o['c:bops']} toggle={() => set('c:bops')} z={1}>
        {opsBB && <div className="bus-breadboard" style={{ position: 'absolute', left: opsBB.x - ops.x, top: opsBB.y - ops.y, width: opsBB.w, height: opsBB.h }}>
          <CompOpsBoard v={{ mc: LC('mortgages'), depc: LC('savings'), ec: LC('equity'), wc: LC('interbank'), cashc: LC('reserves') != null && LC('cb_borrowing') != null ? LC('reserves')! - LC('cb_borrowing')! : null,
            sc: tv('I(Bk_sc)') != null ? 100 * tv('I(Bk_sc)')! : null, lfc: LC('firm_loans'), sf: LC('fshare'), step2: result.year[at] >= result.year[0] + (cinfo?.stepYear ?? 3) ? cinfo?.rsStep ?? 0 : 0 }}/></div>}
      </Block>
      <Block r={tre} label="Treasury" tone="bank-l1" open={!!T} toggle={() => set('c:tre')} z={T ? 0 : 1}/>
      {parts}
    </>;
  }
  const sotR: R = { x: Math.max(fs.x + fs.w, cbk.x + cbk.w) + 130, y: fs.y, w: 460, h: 800 };  // the SOT card right of the Financial sector and the central bank
  const W = (sot ? sotR.x + sotR.w : fs.x + fs.w) + 120, H = Math.max(fs.y + fs.h, cbk.y + cbk.h, R.gov.y + R.gov.h, R.sec.y + R.sec.h, R.hm.y + R.hm.h, R.households.y + R.households.h, R.firms.y + R.firms.h, B.y + B.h, comp.y + comp.h, sot ? sotR.y + sotR.h : 0) + 140;  // (y from 0: the Government sits above the Housing Market)
  // the card of a clicked flow, return, bus or shock
  const cardFor = (pick: Pick): ReactNode => {
    const series = (signal: string) => readTrace(result, signal);
    const rows: { label: string; unit: string; y?: number[]; min?: number; head?: string }[] = [];
    let title = '', note = '';
    if (pick.kind === 'flow' || pick.kind === 'ret') {
      // one click, one plot (Jesse, 7 Dec 2026: 'only that plot, not the rest'): the flow on the line that was clicked
      const f = flowOf(pick.id); title = f?.label ?? pick.id;
      if (f && pick.kind === 'flow') { if (LED[f.id]) rows.push({ label: `${f.label}${compOn ? ' (both banks)' : ''}, a year`, unit: 'model units / year', y: sideSeries(f.id) as number[] | undefined });
        else if (SIDE[f.id]) { const [sg, lb] = SIDE[f.id][pick.who ?? ''] ?? SIDE[f.id].households; title = lb; rows.push({ label: lb + ', a year', unit: f.unit, y: series(sg) }); }
        else rows.push({ label: f.label, unit: f.unit, y: series(f.signal) }); }
      if (f?.port && pick.kind === 'ret') { const y = series(effSig(f.id)), y0 = y?.find(x => x != null);  // as a change since the start: the level is a reference of the netlist (e.g. −60 at savings)
        rows.push({ label: 'e · change of the incentive since the start', unit: 'model units', y: y && y0 != null ? y.map(x => x == null ? x : x - y0) as number[] : undefined }); }
    } else if (pick.kind === 'bus') {
      // per channel (Jesse, 2 Dec 2026: 'what do I measure, what flow going where'): its direction, then each side's value
      const b = BUSES.find(x => x.id === pick.id)!, n = b.flows.length;
      title = n > 1 ? `${b.label}: ${n} channels in one cable` : b.label;
      note = n > 1 ? 'Each channel is its own node: what one side sends, the other side receives (+ = in the direction of the arrow). The channels travel together but are never added.' : 'One flow on this connection.';
      const who = (a: string) => a === 'bank' ? (compOn ? 'the banks' : 'My Bank') : (map.agents[a]?.label ?? a).toLowerCase();
      const flip = (y: number[] | undefined, k: number) => y?.map(x => x == null ? x : x * k) as number[] | undefined;
      b.flows.forEach((id, j) => { const f = flowOf(id); if (!f) return;
        rows.push({ head: `Channel ${j + 1} · ${f.label}: ${who(f.source)} → ${who(f.target)}`, label: `${b.id}${j}market`, unit: '', y: undefined });
        if (LED[id]) {  // in bank units per year; the other side of the node receives exactly the banks' sum (the netlist's own current is in its scaled units)
          const me = flip(series('Ledger:' + LED[id][0]), LED[id][1]), cp = compOn ? flip(series('LedgerC:' + LED[id][0]), LED[id][1]) : undefined;
          const other = f.source === 'bank' ? f.target : f.source;
          rows.push({ label: `${f.label} · ${who(other)}${who(other).endsWith('s') ? '’' : '’s'} side${compOn ? ' (= My Bank + competitor)' : ' (= My Bank)'}`, unit: 'model units / year', y: sideSeries(id) as number[] | undefined });
          rows.push({ label: `${f.label} · My Bank`, unit: 'model units / year', y: me });
          if (cp) rows.push({ label: `${f.label} · competitor`, unit: 'model units / year', y: cp });
        } else if (SIDE[id]) Object.values(SIDE[id]).forEach(([sg, lb]) => rows.push({ label: lb, unit: f.unit, y: series(sg) }));
        else rows.push({ label: `${f.label} · flow`, unit: f.unit, y: series(f.signal) }); });
      // securities market (9 Dec 2026, Jesse's MacroNetwork): the branch beside the banks on the savings port
      if (b.id === 'deposit' && ctl?.p.sec_on) {
        rows.push({ head: 'Securities · households → securities market (its own port, beside the savings)', label: 'secmarket', unit: '', y: undefined });
        rows.push({ label: 'Securities bought, a year (the port branch L§Securities + the savings out of the deposits)', unit: 'model units / year', y: series('I(Bk_secbuy)') });
        rows.push({ label: 'Extra securities held (C§Securities_held)', unit: 'model units', y: series('I(Bk_hsec)') }); }
    } else if (pick.kind === 'bflow' || pick.kind === 'cflow') {
      const c = pick.kind === 'cflow', f = flowOf(pick.id), A = (c ? result.ledger_comp : result.ledger)?.accounts ?? {}, k = LED[pick.id]?.[0] ?? '';
      title = `${c ? 'Competitor' : 'My Bank'}: ${f?.label ?? pick.id}`;
      // in the line's direction, as its f meter (3 Dec 2026: the card showed 'repaid − newly lent' against the meter's sign)
      if (A[k]) { const sg = LED[pick.id]?.[1] ?? 1, y = series((c ? 'LedgerC:' : 'Ledger:') + k);
        rows.push({ label: sg < 0 ? `${(LED[pick.id]?.[2] ?? A[k].label).replace(/^./, ch => ch.toUpperCase())} (+ = in the arrow's direction)` : A[k].label, unit: A[k].unit, y: sg < 0 ? y?.map(x => x == null ? x : -x) as number[] | undefined : y }); }
    } else if (pick.kind === 'ibf' || pick.kind === 'ibe') {
      const cc = pick.id.startsWith('c'), A = (cc ? result.ledger_comp : result.ledger)?.accounts ?? {}, row = (id: string) => { if (A[id]) rows.push({ label: A[id].label, unit: A[id].unit, y: series((cc ? 'LedgerC:' : 'Ledger:') + id) }); };
      if (cc) { title = pick.id === 'cloans' ? 'Competitor: interbank loans' : 'Competitor: interbank interest'; note = 'The competitor\'s port on the interbank market.';
        row(pick.kind === 'ibf' ? (pick.id === 'cloans' ? 'cf_ib_loans' : 'ib_interest') : (pick.id === 'cloans' ? 'ib_loan_rate' : 'rfr_short')); }
      else if (pick.id === 'loans') { title = 'Interbank loans'; note = 'Net borrowing from other banks and the central bank: deposits of other banks + central-bank borrowing − reserves.'; row(pick.kind === 'ibf' ? 'cf_ib_loans' : 'ib_loan_rate'); }
      else { title = 'Interbank interest'; note = pick.kind === 'ibf' ? 'Net interest paid to other banks and the central bank.' : 'The risk-free curve (central bank, ECB AAA): Treasury reads it here and prices each product at its maturity.';
        if (pick.kind === 'ibf') row('ib_interest'); else ['rfr_short', 'rfr_10', 'rfr_30'].forEach(row); }
    } else if (pick.kind === 'shock' && sotRep) {
      title = 'Rate shock: ' + sotName; note = `Change of the zero rate per maturity (EU RTS 2024/856 sizes), a step in year ${(result.year[0] + 3).toFixed(0)}. It moves the risk-free curve (Central bank block); My Bank sees it only through the interbank port, where Treasury prices savings at the short end, loans at 10 years and mortgages at 30 years.`;
    } else if (pick.kind === 'cbs') {
      title = 'Statistics office (CBS)'; note = 'Its inputs: construction payments and new construction from the Housing Market. The controller reads the price, the construction payments I(Construction_cost).';
      rows.push({ label: 'Construction payments, a year (I(Construction_cost))', unit: 'model units / year', y: series('I(Construction_cost)') });
      rows.push({ label: 'New construction, a year (I(Construction))', unit: '# / year', y: series('I(Construction)') });
      const y = series('I(Bk_p)'); rows.push({ label: 'House price index (start 100)', unit: 'index', y: y?.map(x => x == null ? x : 100 * x) as number[] | undefined });
    } else if (pick.kind === 'gov' && pick.id === 'tax') {
      title = 'Tax administration'; note = 'Collects the income tax at the income port and the VAT at the consumption port, and pays the subsidy the Housing ministry decides; the account sums the difference since the start.';
      rows.push({ label: 'Subsidy paid, a year', unit: 'model units / year', y: series(uSig) });
      rows.push({ label: 'Income tax received, a year', unit: 'model units / year', y: series('I(Income_tax)') });
      rows.push({ label: 'VAT received, a year', unit: 'model units / year', y: series('I(Vat)') });
      rows.push({ label: 'Account: tax above its start − subsidies, summed', unit: 'model units', y: series('I(Bk_gov_acc)') });
    } else if (pick.kind === 'gov') {
      title = 'Housing ministry: price controller'; note = loopOn ? 'Closed loop: the PID sets the owner-occupier subsidy from the error r − y (the thesis\'s gains, designed on the housing netlist).' : 'Open loop: the controller is switched off; the subsidy is the step in the scenario.';
      rows.push({ label: 'Subsidy the government pays, a year', unit: 'model units / year', y: series(uSig) });
      if (loopOn) rows.push({ label: 'Error e = r − y (start price − price)', unit: 'model units', y: series('I(Error)') });
      rows.push({ label: 'Government account: tax above its start − subsidies, summed', unit: 'model units', y: series('I(Bk_gov_acc)') });
    } else if (pick.kind === 'sec') {
      title = 'Securities market'; note = 'Households choose at their own node between consumption, savings and securities; the market\'s incentive (the expected return against the savings rate) sets how much they hold. Demo values.';
      rows.push({ label: 'Securities bought, a year (the port branch L§Securities + the savings out of the deposits)', unit: 'model units / year', y: series('I(Bk_secbuy)') });
      rows.push({ label: 'Extra securities held (C§Securities_held)', unit: 'model units', y: series('I(Bk_hsec)') });
      rows.push({ label: 'Securities price index (start = 100)', unit: 'index', y: series('I(Bk_psec)') });
      // securities-market shock (11 Dec 2026): the households' holdings at market value (DNB: 241.9 bn = 36.2 at the start)
      rows.push({ label: "Households' securities at market value (start 36.2 = 241.9 bn, DNB)", unit: 'model units', y: series('I(Bk_hval)') });
      rows.push({ label: 'Return paid to the households, a year (B§Securities_return)', unit: 'model units / year', y: series('I(Securities_return)') });
    } else if (pick.kind === 'cap') {
      title = 'Borrowing capacity';
      const y = series('I(Borrowing_capacity)'); rows.push({ label: 'What households can borrow, start = 100 (income + owner subsidy)', unit: 'index', y: y?.map(x => x == null ? x : 100 * x) as number[] | undefined });
    } else if (pick.kind === 'ce') {
      // the competitor's effort on this line: the rate it sets for it (Jesse, 30 Nov 2026: only what is clicked)
      const [k, nm] = pick.id === 'deposit' ? ['srate', 'savings rate'] : pick.id === 'firm' ? ['frate', 'loan rate'] : ['rate', 'mortgage rate'];
      title = `Competitor: its ${nm}`; note = 'e · the rate the competitor sets on this line; borrowers and savers compare it with My Bank\'s.';
      rows.push({ label: `Its ${nm}`, unit: '%', y: series('LedgerC:' + k) });
    } else if (pick.kind === 'comp') {
      title = 'Competitor bank'; note = 'Its own ALM desk sets its mortgage rate; its savings rate is My Bank\'s plus its ALCO\'s step. Values not calibrated.';
      ([['Tier 1 capital ratio', 'I(Bk_t1c)'], ['Market share of mortgages', 'I(Bk_sharec)'], ['NSFR', 'I(Bk_nsfrc)'], ['Mortgage rate', 'I(Bk_rmc)'], ['Savings rate', 'I(Bk_rsc)']] as const).forEach(([l, k]) => rows.push({ label: l, unit: '%', y: series(k), min: k === 'I(Bk_t1c)' ? 6 : undefined }));
    } else {
      const d = map.disturbances.find(x => x.id === pick.id); title = d?.label ?? pick.id;
      if (d) rows.push({ label: 'd · shock', unit: d.unit, y: series(d.signal) });
    }
    return <div key={pick.kind + ':' + pick.id} className="bus-pick nodrag nowheel" style={{ left: pick.at[0] + 14, top: pick.at[1] + 14 }} onClick={e => e.stopPropagation()}>
      <div className="bus-pick-head"><b>{title}</b><button className="ghost small" aria-label="Close" onClick={() => closePick(pick)}>×</button></div>
      {note && !['flow', 'ret', 'bflow', 'cflow', 'ibf', 'ibe', 'ce'].includes(pick.kind) && <small>{note}</small>}  {/* flow cards: the plot only (7 Dec 2026) */}
      {pick.kind === 'shock' && sotRep && (() => { const dz = sotRep.curves[pick.id].map((z, i) => z - sotRep.curves.base[i]), m = sotRep.maturities, W2 = 330, H2 = 120, lo = Math.min(-3.5, ...dz), hi = Math.max(3.5, ...dz);
        const sx = (T: number) => 30 + T / 30 * (W2 - 40), sy = (v: number) => 8 + (hi - v) / (hi - lo) * (H2 - 30);
        return <svg width={W2} height={H2} role="img" aria-label="Rate shock per maturity"><line x1={30} x2={W2 - 10} y1={sy(0)} y2={sy(0)} stroke="#c9cfd8"/>
          <polyline points={m.map((T, i) => `${sx(T)},${sy(dz[i])}`).join(' ')} fill="none" stroke={SOT_RED} strokeWidth={2}/>
          {[lo, 0, hi].map(v => <text key={v} x={26} y={sy(v) + 3} textAnchor="end" className="mini-tick">{v > 0 ? '+' : ''}{v.toFixed(1)} pp</text>)}
          {[0, 10, 20, 30].map(T => <text key={T} x={sx(T)} y={H2 - 6} textAnchor="middle" className="mini-tick">{T} yr</text>)}</svg>; })()}
      {rows.map(r => r.head ? <div key={r.label} className="bus-pick-sec">{r.head}</div> : <div key={r.label}><div className="bus-pick-row">{r.label}</div>{r.y ? <StmtPlot y={r.y} at={at} years={result.year} unit={r.unit} label={r.label} min={r.min}/> : <small className="muted">Not in this run.</small>}</div>)}
    </div>;
  };
  const agent = (id: string) => <Block key={id} r={R[id]} label={id === 'investors' ? 'Housing investors' : map.agents[id]?.label ?? id} tone="agent" open={o[id]} toggle={() => set(id)} info={`${Object.keys(map.layouts[id]?.ports ?? {}).length} port pairs`}>
    {o[id] && <div className="bus-circuit" style={{ position: 'absolute', left: 0, top: HEAD, width: R[id].w, height: R[id].h - HEAD }}>
      <AgentCircuit map={map} agent={id} scenario={scenario} selection={NONE} pick={() => {}} outside={id !== 'firms'} inputs={id === 'firms' ? firmIns : []}/></div>}
  </Block>;
  return <div className="bus-diagram nodrag" style={{ width: W, height: H }}>
    <svg width={W} height={H} className="bus-wires">{wires}</svg>
    <Block r={R.hm} label="Housing Market" tone={o.hm ? 'system-group' : 'system-closed'} open={o.hm} toggle={() => set('hm')} z={0} info="Housing investors · Constructors"/>
    {o.hm && HM2.map(agent)}
    {['households', 'firms'].map(agent)}
    <Block r={R.gov} label="Government" tone="reference" open={!!o.gov} toggle={() => set('gov')}>
      {gs && (() => { const rel = (r: R) => ({ x: r.x - gov.x, y: r.y - gov.y, w: r.w, h: r.h }), body = (k: string, lines: ReactNode, pk: Pick) =>
          <div className="nodrag" style={{ position: 'absolute', left: 0, right: 0, top: HEAD, bottom: 0, padding: '8px 12px', fontSize: 13, lineHeight: 1.45, cursor: 'pointer' }} onClick={e => { e.stopPropagation(); setPick(pk); }} key={k + 'b'}>{lines}</div>;
        const P = (raw('I(Bk_p)') ?? 0) * 100, tx = raw('I(Income_tax)'), acc = raw('I(Bk_gov_acc)'), sub = raw(uSig);
        const tile = (k: 'cbs' | 'min' | 'tax', open: ReactNode, pk: Pick) => <Block key={k} r={rel(gs[k])} label={gs[k].label} tone="reference" open={!!o['g:' + k]} toggle={() => set('g:' + k)} z={3}>
          {o['g:' + k] ? open : body(k, null, pk)}</Block>;
        const atR = (r: R): P => [r.x + r.w, r.y];
        return <>
          {tile('cbs', body('cbs', <><div>Construction payments <b>{fmt(raw('I(Construction_cost)'))}</b> a year</div><div>New construction <b>{fmt(raw('I(Construction)'))}</b> a year</div><div>House price index <b>{fmt(P)}</b> (start 100)</div></>, { kind: 'cbs', id: 'cbs', at: atR(gs.cbs) }), { kind: 'cbs', id: 'cbs', at: atR(gs.cbs) })}
          {tile('min', <div className="bus-breadboard nodrag" style={{ position: 'absolute', left: 8, right: 8, top: HEAD + 8, bottom: 8 }} onClick={e => { e.stopPropagation(); setPick({ kind: 'gov', id: 'gov', at: atR(gs.min) }); }}>
              <ControllerCircuit map={map} scenario={{ ...scenario, feedback: loopOn, kp: G0.gov_kp ?? 1.131, ki: G0.gov_ki ?? 0.666, kd: G0.gov_kd ?? 2.839, derivative_filter: true, share_control: false }} selection={NONE} pick={() => {}} alm
                step={ctl ? (k: GainKey, up: boolean) => { const key = 'gov_' + k, lim: Record<string, [number, number]> = { gov_kp: [0, 50], gov_ki: [0.01, 20], gov_kd: [0, 50] }; if (!lim[key]) return;
                  const v = (G0[key] ?? 1) * (up ? 1.2 : 1 / 1.2); (ctl.setNow ?? ctl.set)(key, Math.min(lim[key][1], Math.max(lim[key][0], v))); } : undefined}/></div>, { kind: 'gov', id: 'gov', at: atR(gs.min) })}
          {tile('tax', <div className="nodrag nowheel" style={{ position: 'absolute', left: 8, right: 8, top: HEAD + 6, bottom: 8, overflow: 'auto' }} onClick={e => e.stopPropagation()}>
              <AtContext.Provider value={{ result, at }}>{([['budget', 'Budget · per year'], ['account', 'Account · since the start']] as const).map(([gid, t]) => <div key={gid} style={{ marginBottom: 10 }}><div style={{ fontWeight: 700, fontSize: 13, margin: '2px 0 4px' }}>{t}</div><BankStatements only={gid} gov/></div>)}</AtContext.Provider></div>, { kind: 'gov', id: 'tax', at: atR(gs.tax) })}
        </>; })()}
    </Block>
    {/* the Financial market (9 Dec 2026): the Securities market (its breadboard opens with its own +) and an empty Bond market */}
    <Block r={R.sec} label="Financial market" tone={o.sec ? 'fin-group' : 'fin-closed'} open={!!o.sec} toggle={() => set('sec')}>
      {o.sec && (() => { const st = g.fmSub.sec, bd = g.fmSub.bond; return <>
        <Block r={st} label="Securities market" tone={secOn ? 'fin-closed' : 'fin-closed off'} open={!!o['f:sec']} toggle={secOn ? () => set('f:sec') : undefined} z={3}>
          {o['f:sec'] && secOn && <div className="bus-breadboard" style={{ position: 'absolute', left: 8, right: 8, top: HEAD + 6, bottom: 8 }}>
            <SecBoard net={nm => (result.netlist ?? '').split('\n').find(l => l.startsWith(nm + ' ')) ?? ''} v={{ eBuy: raw('V(nsec1)'), iBuy: raw('I(Securities)'), vC: (raw('V(nsec2)') ?? 0) - (raw('V(nsec3)') ?? 0), H: raw('I(Bk_hsec)'),
              gap: raw('I(Bk_sec_gap)'), eRet: raw('V(nsecr)'), iRet: raw('I(Securities_income)'), yld: 0.04, P: raw('I(Bk_psec)') }}/></div>}
        </Block>
        <Block r={bd} label="Bond market" tone="fin-closed" z={3}/></>; })()}
    </Block>
    {/* Other banks next to the Central bank (9 Dec 2026, Jesse: out of the financial sector, bundled with the central bank) */}
    <div className="map-node fin-group" style={{ position: 'absolute', left: fs.x - 24, top: fs.y - HEAD - 20, width: Math.max(fs.w, cbk.w) + 48, height: cbk.y + cbk.h + 24 - (fs.y - HEAD - 20), zIndex: 0 }}><div className="block-head"><strong>Banks and central bank</strong></div></div>
    <Block r={fs} label="Other banks" tone="fin-closed" z={1}/>
    <Block r={cbk} label="Central bank" tone="fin-closed" open={!!o.cb} toggle={() => set('cb')} z={1}/>
    {o.cb && <><div className="bus-fs-note" style={{ left: cbk.x + 20, top: cbk.y + HEAD + 10, width: cbk.w - 40 }}>risk-free curve (ECB AAA, set outside the model): the ECB sets the short end with its policy rates, the bond market the long end; it reaches the banks through the interbank market</div>
      <YieldCurve r={yc} result={result} at={at}
        shock={sotName && sotRep ? { m: sotRep.maturities, dz: sotRep.curves[sot].map((z, i) => z - sotRep.curves.base[i]), name: sotName, after: result.year[at] >= result.year[0] + 3 } : undefined}/></>}
    {sotName && sotRep && <SotCard r={sotR} rep={sotRep} sel={sot} pick={setSot}/>}
    {/* the competitor: a bank like My Bank; open (+) it shows its own statements (Jesse) */}
    <Block r={comp} label="Competitor bank" tone={'bank-closed bus-comp' + (compOn ? '' : ' off') + (o.comp ? ' open' : '')} z={o.comp ? 0 : 2} open={o.comp} toggle={compOn ? () => set('comp') : undefined} extra={<>{ctl && <CompSwitch on={compOn} toggle={() => { if (compOn) (ctl.setNow ?? ctl.set)('competitor', 0); else { (ctl.setNow ?? ctl.set)('comp_gap_pp', 0); (ctl.setNow ?? ctl.set)('comp_t1_target_pct', 0); (ctl.setNow ?? ctl.set)('competitor', 1); } }}/>}
      {compOn && <CurveBtn on={!!o['c:curve']} toggle={() => set('c:curve')} who="the competitor"/>}</>}>
    </Block>

    <Block r={B} label="My Bank" tone={o.bank ? 'bank-group' : 'bank-closed'} open={o.bank} toggle={() => set('bank')} z={0} info="Treasury · Operations" extra={<CurveBtn on={!!o.curve} toggle={() => set('curve')} who="My Bank"/>}/>
    {inside}
    {o.curve && <BankCurve r={g.inner?.curve ?? { x: B.x + 16, y: B.y + HEAD + 12, w: B.w - 32, h: Math.min(250, B.h - HEAD - 24) }} result={result} at={at}
      shockIdx={sot ? Math.max(0, result.year.findIndex(y => y >= result.year[0] + 3) - 1) : null}/>}
    {o['c:curve'] && compOn && <BankCurve comp r={g.cin?.curve ?? { x: comp.x + 20, y: comp.y + HEAD + 12, w: comp.w - 40, h: Math.min(240, comp.h - HEAD - 24) }} result={result} at={at}
      shockIdx={sot ? Math.max(0, result.year.findIndex(y => y >= result.year[0] + 3) - 1) : null}/>}
    {compInside}
    <DotLayer W={W} H={H} paths={dots} playing={playing}/>
    <svg width={W} height={H} className="bus-wires bus-over">{over}</svg>
    {picks.map(cardFor)}
  </div>;
}

const nodeTypes = { diagram: Diagram };

// the tour's bar at the bottom of the canvas (as the government tour's TourBar): steps, text, Back / Next, leave (×)
function BankTourBar({ step, go, exit, onAction }: { step: number; go: (i: number) => void; exit: () => void; onAction?: (id: string) => void }) {
  const t = BANK_TOUR[step];
  return <div className="tour-bar bank-tour" role="region" aria-label="Guided tour" onClick={e => e.stopPropagation()}>
    <div className="tour-steps">{BANK_TOUR.map((x, i) => <button key={i} className={i === step ? 'on' : i < step ? 'done' : ''} title={x.title} aria-label={`Step ${i + 1}: ${x.title}`} onClick={() => go(i)}>{i + 1}</button>)}</div>
    <div className="tour-text"><strong>{step + 1}. {t.title}</strong><span>{t.text}</span></div>
    <div className="tour-nav">{t.action && onAction && <button className="secondary tour-action" onClick={() => onAction(t.action!.id)}>{t.action.label}</button>}
      <button className="ghost" disabled={step === 0} onClick={() => go(step - 1)}><ChevronLeft size={15}/> Back</button>
      <button className="primary" disabled={step === BANK_TOUR.length - 1} onClick={() => go(step + 1)}>Next <ChevronRight size={15}/></button>
      <button className="ghost" aria-label="Leave the tour" title="Leave the tour (the scenario stays)" onClick={exit}><X size={15}/></button></div>
  </div>;
}


type ShockProps = { crisisOn: boolean; shock: number; setShock: (k: number) => void; alm: boolean; setAlm: (v: boolean) => void; story: number; setStory: (k: number) => void; caption?: string; cinfo?: CompInfo; ctl?: Ctl; busy?: boolean; onAction?: (id: string) => void; onPortfolio?: (calendarYear: number | null) => void; onLab?: (i: number, me: 'open' | 'closed', comp: 'open' | 'closed') => void };
const LAB = 99;  // the Rate lab's run on the canvas (its caption), not a tour step
function Inner({ result, desk, patch, toolsSlot, crisisOn, shock, setShock, alm, setAlm, story, setStory, caption, cinfo, ctl, busy, onAction, onPortfolio }: { result: Result; desk: ReactNode; patch: (m: MapData) => MapData; toolsSlot?: HTMLElement | null } & ShockProps) {
  const n = result.year.length;
  const buses = true;  // the Ports view switch is gone (Jesse, 27 Nov 2026): always the combined lines
  // Supervisory Outlier Test: '' = no rate shock; a scenario id shows it on the canvas (report fetched once)
  // the rate shock is a scenario input (Bank.tsx: shock_scen): choosing one runs the whole bank netlist with it
  const sot = shock > 0 ? SOT_SC[shock - 1] : '', [sotRep, setSotRep] = useState<SotReport | null>(null);
  const setSot = useCallback((s: string) => { setShock(s ? SOT_SC.indexOf(s) + 1 : 0); }, [setShock]);
  useEffect(() => { if (sot && !sotRep) api<SotReport>('/bank/sot').then(setSotRep).catch(() => {}); }, [sot, sotRep]);  // buses on by default (M. Mendel, 26 Nov 2026)
  const [sizes, setSizes] = useState<Record<string, P>>({}), playRef = useRef(false);
  // A1: no layout change while Play runs (a measured height is a 'fit:' size; dragged sizes come from the user)
  const resize = useCallback((k: string, s: P | null) => { if (playRef.current && k.startsWith('fit:')) return; setSizes(old => { const n = { ...old }; if (s) n[k] = s; else delete n[k]; return n; }); }, []);  // Ports (default): the port pairs wired directly; Buses: one bus per conserved quantity
  const [at, setAt] = useState(0),   // at the start (Jesse, 9 Dec 2026: 'not the end of the simulation')
   [playing, setPlaying] = useState(false), [o, setO] = useState<Open>({});
  playRef.current = playing;
  // a new build stops Play: the old run must not keep playing (Jesse, 2 Dec 2026)
  useEffect(() => { if (busy || ctl?.pending) setPlaying(false); }, [busy, ctl?.pending]);
  // after Build the cursor starts at the first year (Jesse, 2 Dec 2026), ready for Play: pending true -> false marks a build
  const wasPending = useRef(false), built = useRef(false);
  useEffect(() => { if (wasPending.current && !ctl?.pending) built.current = true; wasPending.current = !!ctl?.pending; }, [ctl?.pending]);
  // every new run, not only a Build (9 Dec 2026, Jesse: 'default the start when the build is done'): the canvas switches run at once
  useEffect(() => { if (!busy) { setAt(0); built.current = false; } }, [result, busy]);
  // a toolbar rate shock no longer moves the cursor: the run starts at the beginning (4 Dec 2026, Jesse)
  const [map0, setMap] = useState<MapData | null>(null);
  const rf = useReactFlow();
  useEffect(() => { api<MapData>('/model/map').then(m => setMap(patch(m))).catch(() => setMap(null)); }, [patch]);
  // every drawn bank element shows the netlist line that was simulated (7 Dec 2026, Jesse: 'it needs to check out'),
  // read from the run itself, not typed in by hand
  const map = useMemo(() => map0 && withNetlist(map0, result.netlist), [map0, result.netlist]);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setAt(a => { if (a >= n - 1) { setPlaying(false); return a; } return a + 1; }), 60);
    return () => window.clearInterval(id);
  }, [playing, n]);
  const scenario = useMemo(() => ({ ...result.scenario, feedback: false }) as Scenario, [result]);
  // the Mortgage portfolio box open: the side panel values the book at the cursor (not while Play runs)
  useEffect(() => { if (!onPortfolio) return; if (!o.port || !o.tre || !o.bank) onPortfolio(null); else if (!playing) onPortfolio(result.year[Math.min(at, n - 1)]); }, [o.port, o.tre, o.bank, at, playing, result, n, onPortfolio]);
  // Open or close a block and zoom to it (closing zooms back out to the level above)
  const set = useCallback((k: string) => setO(old => {
    const next: Open = { ...old, [k]: !old[k] };
    const subs = STMT.map(x => x[0]);
    if (k === 'bank' && !next.bank) for (const x of ['alco', 'bops', 'tre', 'bs', 'acc', 'desk', 'port', ...subs]) next[x] = false;
    if (k === 'bops' && !next.bops) next.bs = false;
    if (k === 'tre' && !next.tre) for (const x of ['acc', 'alco', 'desk', 'port', ...subs]) next[x] = false;
    if (k === 'hm' && !next.hm) for (const x of CPB4) next[x] = false;
    if (k === 'gov' && !next.gov) for (const x of ['g:cbs', 'g:min', 'g:tax']) next[x] = false;   // the Government's sub-agents
    if (k === 'sec' && !next.sec) next['f:sec'] = false;   // the Financial market's Securities market
    if (k === 'acc' && !next.acc) for (const x of subs) next[x] = false;
    // the competitor's blocks (prefix 'c:'), the same rules; they open in place
    if (k === 'comp' && !next.comp) for (const x of ['alco', 'bops', 'tre', 'acc', 'desk', 'port', ...subs]) next['c:' + x] = false;
    if (k === 'c:tre' && !next['c:tre']) for (const x of ['acc', 'alco', 'desk', 'port', ...subs]) next['c:' + x] = false;
    if (k === 'c:acc' && !next['c:acc']) for (const x of subs) next['c:' + x] = false;
    if (k.startsWith('c:')) return next;
    if (!map) return next;
    const g = geometry(next, map, sizes), byId: Record<string, R | undefined> = { ...g.R, ...g.inner?.t?.sub, bops: g.inner?.ops, tre: g.inner?.tre, bs: g.inner?.bs, acc: g.inner?.t?.acc, desk: g.inner?.t?.desk };
    const target = next[k] ? byId[k] : subs.includes(k) ? byId.acc : (k === 'bs') ? g.inner?.ops : (k === 'acc' || k === 'desk') ? g.inner?.tre : (k === 'bops' || k === 'tre') ? g.R.bank : undefined;
    if (k === 'acc' || k === 'port' || k === 'fs' || k === 'alco' || k === 'curve' || k === 'cmp' || subs.includes(k)) return next;  // Accounting and its statements open in place, no zoom (Jesse)
    window.setTimeout(() => { if (target) rf.fitBounds({ x: target.x - 40, y: target.y - 40, width: target.w + 80, height: target.h + 80 }, { duration: 450 }); else rf.fitView({ duration: 450, padding: 0.04 }); }, 40);
    return next;
  }), [rf, map, sizes]);
  const autoPlots = useMemo(() => story > 0 && story !== LAB ? BANK_TOUR[story - 1]?.plots : undefined, [story]);
  // lines lit by an opened statement line (BankStatements' OriginCtx), per statement box
  const [litMap, setLitMap] = useState<Record<string, string[]>>({}), [acctMap, setAcctMap] = useState<Record<string, Record<string, string[]>>>({});
  const report = useCallback((owner: string, lines: string[], accts: Record<string, string[]> = {}) => {
    setLitMap(m => (m[owner] ?? []).join() === lines.join() ? m : { ...m, [owner]: lines });
    setAcctMap(m => JSON.stringify(m[owner] ?? {}) === JSON.stringify(accts) ? m : { ...m, [owner]: accts }); }, []);
  const litAccts = useMemo(() => { const out = { me: {} as Record<string, string[]>, comp: {} as Record<string, string[]> };
    for (const [owner, a] of Object.entries(acctMap)) { const t = owner.startsWith('c:') ? out.comp : out.me;
      for (const [id, tags] of Object.entries(a)) for (const g of tags) (t[id] ??= []).includes(g) || t[id].push(g); }
    return out; }, [acctMap]);
  const lit = useMemo(() => [...new Set(Object.values(litMap).flat())].sort(), [litMap]);
  const nodes = useMemo<Node[]>(() => map ? [{ id: 'd', type: 'diagram', position: { x: 0, y: 0 }, draggable: false, selectable: false, focusable: false, style: { pointerEvents: 'all' },
    data: { result, o, set, map, scenario, desk, buses, sizes, resize, crisisOn, sot, sotRep, setSot, cinfo, ctl, autoPlots, tourKey: story, lit } }] : [], [result, o, set, map, scenario, desk, buses, sizes, resize, crisisOn, sot, sotRep, setSot, cinfo, ctl, autoPlots, story, lit]);
  const tick = useMemo(() => ({ at: Math.min(at, n - 1), playing }), [at, n, playing]);
  // a story step opens the blocks it is about and fits the view
  // a tour step (BankTour.ts) opens the blocks it is about, fits the view and may start Play
  useEffect(() => { if (!story) return;
    const t = story === LAB ? null : BANK_TOUR[story - 1];
    setO(t ? { ...t.open } : { bank: true, comp: true });
    if (t?.play) { setAt(0); setPlaying(true); } else setPlaying(false);
    const id = window.setTimeout(() => rf.fitView({ duration: 500, padding: 0.04 }), 700); return () => window.clearTimeout(id); }, [story, rf]);
  const tools = <div className="bus-time">
      <button className={story > 0 && story !== LAB ? 'primary small' : 'secondary small'} onClick={() => setStory(story > 0 && story !== LAB ? 0 : 1)}>Guided tour</button>
      {ctl?.pending && <button className="primary small" onClick={() => ctl.build?.()} title="Run the simulation with the ALCO's new choices">Build</button>}
      <button className="ghost" disabled={!!busy || !!ctl?.pending} title={ctl?.pending ? 'Press Build first: the ALCO’s choices are not built yet' : busy ? 'Building the new run…' : undefined} aria-label={playing ? 'Pause' : 'Play through time'} onClick={() => { if (at >= n - 1) setAt(0); setPlaying(p => !p); }}>{playing ? <Pause size={14}/> : <Play size={14}/>}</button>
      {busy && <small className="muted">Building…</small>}
      <span>{result.year[Math.min(at, n - 1)].toFixed(1)}</span>
      <input type="range" min={0} max={n - 1} value={Math.min(at, n - 1)} onChange={e => { setPlaying(false); setAt(+e.target.value); }}/>
      <div className="segmented small" role="group" aria-label="My Bank's feedback" title="Closed loop: the ALM desk corrects its rates on the Tier 1 and NSFR errors. Open loop: the desk still sets the rates, without feedback."><button className={alm ? 'active' : ''} aria-pressed={alm} onClick={() => setAlm(true)}>Closed loop</button><button className={!alm ? 'active' : ''} aria-pressed={!alm} onClick={() => setAlm(false)}>Open loop</button></div>
      <label className="sot-pick">Rate shock (SOT) <select aria-label="Rate shock (SOT)" value={sot} onChange={e => setSot(e.target.value)}>
        <option value="">none</option>{SOT_SC.map(sc => <option key={sc} value={sc}>{sc.replace('_', ' ').replace(/^./, c => c.toUpperCase())}</option>)}</select></label>
      <button className="ghost small" onClick={() => { setO({}); window.setTimeout(() => rf.fitView({ duration: 450, padding: 0.04 }), 40); }}>Close all</button>
    </div>;
  return <>
    {toolsSlot ? createPortal(tools, toolsSlot) : tools}
    <div className={'bus-canvas' + (story > 0 && story !== LAB ? ' touring tour-' + story : '')}>{story > 0 && story !== LAB && <BankTourBar step={story - 1} go={i => setStory(i + 1)} exit={() => setStory(0)} onAction={onAction}/>}{story === LAB && caption && <div className="story-caption"><b>Rate lab.</b> {caption}</div>}{map ? <OriginCtx.Provider value={report}><LitAcctCtx.Provider value={litAccts}><Tick.Provider value={tick}><ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.04 }} minZoom={0.05} maxZoom={4} proOptions={{ hideAttribution: true }} nodesDraggable={false}><Controls showInteractive={false}/></ReactFlow></Tick.Provider></LitAcctCtx.Provider></OriginCtx.Provider> : <p className="muted">Loading the model…</p>}</div>
  </>;
}

export function BankBusView({ result, desk, patch, toolsSlot, ...sp }: { result: Result; desk: ReactNode; patch: (m: MapData) => MapData; toolsSlot?: HTMLElement | null } & ShockProps) {
  return <section className="panel bus-view"><ReactFlowProvider><Inner result={result} desk={desk} patch={patch} toolsSlot={toolsSlot} {...sp}/></ReactFlowProvider></section>;
}
