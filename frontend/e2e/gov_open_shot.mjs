// The Government's three sub-agents (9 Dec 2026): closed tiles, then each opened; the loop switch on the measurement
// line closes the loop. Shots: gov_tiles.png, gov_all_open.png
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? '.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2500);
await page.getByRole('button', { name: 'Expand Government' }).first().dispatchEvent('click'); await page.waitForTimeout(1200);
const names = ['Statistics office (CBS)', 'Housing ministry', 'Tax administration'];
for (const n of names) if (!(await page.getByRole('button', { name: 'Expand ' + n }).count())) fail.push('no sub-agent ' + n);
const shot = async (file) => { const gov = page.locator('.map-node', { hasText: 'Government' }).first(); await gov.scrollIntoViewIfNeeded();
  const r = await gov.boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  const r2 = await gov.boundingBox(); const x = Math.max(0, r2.x - 40), y = Math.max(0, r2.y - 230);
  await page.screenshot({ path: `${out}/${file}`, clip: { x, y, width: Math.min(1800 - x, r2.width + 80), height: Math.min(1100 - y, r2.height + 270) } }); };
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(800);
const gov = page.locator('.map-node', { hasText: 'Government' }).first(); const g0 = await gov.boundingBox();
await page.mouse.move(g0.x + g0.width / 2, g0.y + g0.height / 2); for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, -200); await page.waitForTimeout(200); }
await page.waitForTimeout(600); await shot('gov_tiles.png');
const sw = page.locator('g.fb-switch', { hasText: 'open loop' }).last(); await sw.dispatchEvent('click'); await page.waitForTimeout(6000);
if (!(await page.locator('g.fb-switch', { hasText: 'closed loop' }).count())) fail.push('the switch did not close the loop');
for (const n of names) { await page.getByRole('button', { name: 'Expand ' + n }).first().dispatchEvent('click'); await page.waitForTimeout(500); }
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(800);
const g1 = await gov.boundingBox(); await page.mouse.move(g1.x + g1.width / 2, g1.y + g1.height / 2); await page.mouse.wheel(0, -200); await page.waitForTimeout(800);
await shot('gov_all_open.png');
if (!(await page.locator('svg[aria-label="Controller circuit"]').count())) fail.push('no controller breadboard in the Housing ministry');
console.log(JSON.stringify({ fail, errors }));
await browser.close();
