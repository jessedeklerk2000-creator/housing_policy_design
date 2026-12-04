// two-line plots in the portfolio box (4 Dec 2026): the second line is drawn (grey), not a black dot
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
for (const n of ['My Bank', 'Treasury', 'Mortgage portfolio']) { await page.getByRole('button', { name: `Expand ${n}` }).first().dispatchEvent('click'); await page.waitForTimeout(1500); }
await page.getByLabel('Rate shock (SOT)').selectOption('parallel_down'); await page.waitForTimeout(1500);
await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 }); await page.waitForTimeout(2500);
const box = page.locator('.port-body').first();
await box.locator('.port-row', { hasText: 'Convexity' }).first().click(); await page.waitForTimeout(600);
const card = box.locator('.port-card').first(); const strokes = await card.locator('polyline').evaluateAll(ps => ps.map(p => getComputedStyle(p).stroke));
const legend = await card.locator('small').innerText();
await card.evaluate(el => { el.style.transform = 'none'; }); await page.screenshot({ path: 'e2e/shots/port_pair.png' });
console.log(JSON.stringify({ strokes, legend, errors })); await browser.close();
