// The securities port pairs end on the breadboard's terminals when the Securities market is open (9 Dec 2026)
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? '.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2500);
for (const n of ['Financial market', 'Securities market']) { await page.getByRole('button', { name: 'Expand ' + n }).first().dispatchEvent('click'); await page.waitForTimeout(800); }
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(900);
const sm = page.locator('.map-node', { hasText: 'Securities market' }).last(); const r = await sm.boundingBox();
await page.mouse.move(r.x + 40, r.y + r.height / 2); for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, -200); await page.waitForTimeout(200); }
await page.waitForTimeout(700); const r2 = await sm.boundingBox();
const x = Math.max(0, r2.x - 160), y = Math.max(0, r2.y - 200);
await page.screenshot({ path: `${out}/sec_terminals.png`, clip: { x, y, width: Math.min(1800 - x, 900), height: Math.min(1100 - y, r2.height + 260) } });
console.log(JSON.stringify({ errors })); await browser.close();
