// portfolio box (4 Dec 2026): prepayments bundled; ▸ unfolds the three sources; a source plots over time
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
for (const n of ['My Bank', 'Treasury', 'Mortgage portfolio']) { await page.getByRole('button', { name: `Expand ${n}` }).first().dispatchEvent('click'); await page.waitForTimeout(1500); }
const box = page.locator('.port-body').first();
const folded = await box.locator('.port-row').count();
await box.locator('button.port-ex').first().click(); await page.waitForTimeout(400);
const unfolded = await box.locator('.port-row').count(), kids = await box.locator('.port-line.child').allInnerTexts();
await box.locator('.port-line.child .port-row', { hasText: 'by customers refinancing' }).click(); await page.waitForTimeout(500);
const cards = await box.locator('.port-card').count();
await box.evaluate(el => el.style.background = '#fff'); await box.screenshot({ path: 'e2e/shots/port_bundle.png' });
if (unfolded !== folded + 3 || cards !== 1) fail.push({ folded, unfolded, cards });
console.log(JSON.stringify({ fail, folded, unfolded, kids: kids.map(k => k.replace(/\n/g, ' ')), errors })); await browser.close();
