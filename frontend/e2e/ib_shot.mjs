import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('group', { name: 'Competitor in the market' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(8000);
await page.getByRole('button', { name: 'Expand Financial sector' }).click(); await page.waitForTimeout(2500);
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(1000);
await page.screenshot({ path: 'e2e/shots/ib_open.png' }); console.log(JSON.stringify({ errors })); await browser.close();
