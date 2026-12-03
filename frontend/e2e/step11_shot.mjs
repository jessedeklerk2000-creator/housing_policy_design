// tour step 11 (3 Dec 2026): both banks' mortgage portfolios open
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(3000);
await page.getByRole('button', { name: /^Step 11:/ }).click(); await page.waitForTimeout(2000);
await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 }); await page.waitForTimeout(8000);
const port = await page.locator('.port-body').count();
await page.locator('.bus-canvas').screenshot({ path: 'e2e/shots/tour_11b.png' });
console.log(JSON.stringify({ port, errors })); await browser.close();
