// the bus card per channel (2 Dec 2026): click the Mortgages bus with the competitor on
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1250 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('group', { name: 'Competitor in the market' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(8000);
await page.locator('polyline').filter({ has: page.locator('title', { hasText: 'Mortgages (€): click to plot its flows' }) }).first().dispatchEvent('click'); await page.waitForTimeout(800);
const card = page.locator('.bus-pick').first();
const res = { secs: await card.locator('.bus-pick-sec').allInnerTexts(), rows: await card.locator('.bus-pick-row').allInnerTexts() };
await card.screenshot({ path: 'e2e/shots/bus_card.png' }).catch(() => {});
await page.screenshot({ path: 'e2e/shots/bus_card_page.png' });
console.log(JSON.stringify({ res, errors })); await browser.close();
