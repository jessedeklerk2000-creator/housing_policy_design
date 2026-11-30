// Welcome pop-up of the ALM Lab (30 Nov 2026): on every visit; "Start the guided tour" starts step 1, "Explore on my own"
// closes it.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
const res = {};
await page.goto('http://127.0.0.1:8001/?mode=bank'); await page.waitForSelector('.bank-welcome', { timeout: 90000 });
res.shown = await page.locator('.bank-welcome').count(); await page.screenshot({ path: `${out}/bank_welcome.png` });
await page.getByRole('button', { name: 'Start the guided tour' }).click(); await page.waitForTimeout(5000);
res.tour = (await page.locator('.bank-tour .tour-text strong').innerText().catch(() => '')).slice(0, 30);
await page.goto('http://127.0.0.1:8001/?mode=bank'); await page.waitForSelector('.bank-welcome', { timeout: 90000 });
await page.getByRole('button', { name: 'Explore on my own' }).click(); await page.waitForTimeout(800);
res.closed = await page.locator('.bank-welcome').count(); res.tourAfterExplore = await page.locator('.bank-tour').count();
if (res.shown !== 1 || !res.tour.startsWith('1.') || res.closed || res.tourAfterExplore) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
