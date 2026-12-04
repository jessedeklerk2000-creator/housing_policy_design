// the prepayment element (3 Dec 2026): B§Prepayments in the bank's breadboard, and the investors' port wired to N007
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
const exp = async n => { const b = page.getByRole('button', { name: `Expand ${n}` }); if (await b.count()) { await b.first().dispatchEvent('click'); await page.waitForTimeout(2000); } };
await exp('My Bank'); await exp('Banking Operations');
const found = await page.locator('text=B§Prepayments').count() + await page.locator('.element title', { hasText: 'B§Prepayments' }).count();
await page.locator('.bus-canvas').screenshot({ path: 'e2e/shots/prepay_bank.png' });
await exp('Housing Market'); await exp('Investors');
await page.locator('.bus-canvas').screenshot({ path: 'e2e/shots/prepay_investors.png' });
console.log(JSON.stringify({ found, errors })); await browser.close();
