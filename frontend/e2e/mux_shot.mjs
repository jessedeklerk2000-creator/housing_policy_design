// MUX on the money buses (2 Dec 2026): overview, then My Bank open with the competitor on
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2000);
await page.screenshot({ path: 'e2e/shots/mux_overview.png' });
await page.getByRole('group', { name: 'Competitor in the market' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(8000);
await page.getByRole('button', { name: 'Expand Housing Market' }).click(); await page.waitForTimeout(2500);
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(1000);
await page.screenshot({ path: 'e2e/shots/mux_open.png' });
console.log(JSON.stringify({ mux: await page.locator('.bus-mux').count(), errors })); await browser.close();
