// step 2 (3 Dec 2026): opening Tier 1 and NSFR tags the balance-sheet lines each is built from
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(3000);
await page.getByRole('button', { name: /^Step 2:/ }).click(); await page.waitForTimeout(6000);
const rowBtn = name => page.locator('.stmt-row').filter({ has: page.locator('.stmt-label', { hasText: new RegExp('^' + name) }) }).first();
await rowBtn('Tier 1 capital ratio').click(); await page.waitForTimeout(600);
const tagsT1 = await page.locator('.stmt-tag').allInnerTexts();
const bal = page.locator('.bus-stmt-body').filter({ hasText: 'Total liabilities' }).first();
const balT1 = await bal.locator('.stmt-row').filter({ has: page.locator('.stmt-tag') }).allInnerTexts();
await rowBtn('Net stable funding ratio').click(); await page.waitForTimeout(600);
const balBoth = await bal.locator('.stmt-row').filter({ has: page.locator('.stmt-tag') }).allInnerTexts();
await page.locator('.bus-canvas').screenshot({ path: 'e2e/shots/metric_tags.png' });
await bal.screenshot({ path: 'e2e/shots/metric_tags_bal.png' }).catch(() => {});
console.log(JSON.stringify({ balT1: balT1.map(x => x.replace(/\n/g, ' ')), balBoth: balBoth.map(x => x.replace(/\n/g, ' ')), errors }, null, 1)); await browser.close();
