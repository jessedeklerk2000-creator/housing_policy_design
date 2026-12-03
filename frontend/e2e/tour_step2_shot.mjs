// tour step 2 (3 Dec 2026): the full accounting open (income, cash flow, balance sheet, metrics)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(3000);
await page.getByRole('button', { name: /^Step 2:/ }).click(); await page.waitForTimeout(6000);
const stmts = await page.locator('.bus-stmt-body').count();
await page.locator('.bus-canvas').screenshot({ path: 'e2e/shots/tour_2_full.png' });
console.log(JSON.stringify({ stmts, errors, fail: stmts === 4 ? [] : ['statements open: ' + stmts] })); await browser.close();
