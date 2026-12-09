// The Tax administration's books (9 Dec 2026): Budget and Account statements in the bank's style, values at the cursor
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? '.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2500);
for (const n of ['Government', 'Tax administration']) { await page.getByRole('button', { name: 'Expand ' + n }).first().dispatchEvent('click'); await page.waitForTimeout(800); }
const tax = page.locator('.map-node', { hasText: 'Tax administration' }).last();
const txt = await tax.innerText(); for (const w of ['Budget', 'Income tax', 'VAT', 'Revenue', 'Owner-occupier subsidy', 'Account', 'Income-tax rate']) if (!txt.includes(w)) fail.push('missing ' + w);
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(800);
const r = await tax.boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -200); await page.waitForTimeout(200); }
await page.waitForTimeout(700); const r2 = await tax.boundingBox();
await page.screenshot({ path: `${out}/tax_admin.png`, clip: { x: Math.max(0, r2.x - 20), y: Math.max(0, r2.y - 20), width: Math.min(900, r2.width + 40), height: Math.min(1000, r2.height + 40) } });
console.log(JSON.stringify({ fail, errors })); await browser.close();
