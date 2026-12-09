// Securities market (9 Dec 2026, on by default): its block and two port pairs under the households; click the
// "Securities bought" pair, its card plots the flow; switched off in the scenario panel, the pairs go
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true }); const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 }); const errors = []; p.on('pageerror', e => errors.push(String(e)));
await p.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await p.waitForSelector('.bus-diagram', { timeout: 90000 }); await p.waitForTimeout(1500);
const block = p.locator('.bus-diagram').getByText('Financial market', { exact: true });
const blockSeen = await block.count();
if (blockSeen) await block.first().scrollIntoViewIfNeeded();
const pairLine = (name) => p.locator('polyline').filter({ has: p.locator('title', { hasText: `${name}: click to plot` }) });
const lines = (await pairLine('Securities bought').count()) + (await pairLine('Securities return').count());
if (lines) {  // click the middle of its horizontal segment (the bounding-box centre of an L-shaped line is empty)
  const pt = await pairLine('Securities bought').first().evaluate(el => { const q = el.getAttribute('points').trim().split(/\s+/).map(s => s.split(',').map(Number)); const [a, c] = [q[1], q[2]];
    const m = el.getScreenCTM(); return { x: m.a * (a[0] + c[0]) / 2 + m.e, y: m.d * (a[1] + c[1]) / 2 + m.f }; });
  await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(800); }
const card = await p.locator('.bus-pick', { hasText: 'Securities bought' }).count();
await p.screenshot({ path: process.argv[2] + '/sec_canvas.png' });
// off in the scenario panel: the market and its pairs leave the canvas
await p.getByRole('button', { name: 'Open scenario panel' }).click(); await p.waitForTimeout(300);
await p.locator('.scen-compact .scen-row', { hasText: 'Securities market' }).getByRole('button', { name: 'Off' }).click(); await p.waitForTimeout(800);
await p.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 }); await p.waitForTimeout(1500);
const after = await pairLine('Securities bought').count();
const fail = []; if (errors.length) fail.push('page errors'); if (!blockSeen) fail.push('no block'); if (lines < 2) fail.push('not both pairs'); if (!card) fail.push('no card'); if (after) fail.push('pairs stay when off');
console.log(JSON.stringify({ fail, errors, blockSeen, lines, card, after })); await b.close();
