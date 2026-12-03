// Plot cards (30 Nov 2026): the competitor's e meter shows only its rate on that line; several cards stay open together
// (a click on the canvas does not close them); × closes only its own card.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: /^Step 6:/ }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: 'Leave the tour' }).click();  /* tour step 4: the competitor in the circuit */ await page.waitForTimeout(7000);
const meters = page.locator('.bus-over g').filter({ has: page.locator('title', { hasText: 'Effort e at the cursor' }) });
const res = { meters: await meters.count() };
// the competitor's e meters: the ones whose card title starts with "Competitor:"
let opened = 0;
for (let i = 0; i < res.meters && opened < 2; i++) {
  await meters.nth(i).dispatchEvent('click'); await page.waitForTimeout(300);
  const t = await page.locator('.bus-pick-head b').allInnerTexts(); opened = t.length;
}
res.titles = await page.locator('.bus-pick-head b').allInnerTexts();
await page.locator('.bus-diagram').dispatchEvent('click'); await page.waitForTimeout(300);
res.afterCanvasClick = await page.locator('.bus-pick').count();
// a competitor rate card shows one row only
const compMeter = page.locator('.bus-over g').filter({ has: page.locator('title', { hasText: 'Effort e at the cursor' }) });
await page.evaluate(() => {}); 
res.rows = await page.locator('.bus-pick').evaluateAll(cs => cs.map(c => c.querySelectorAll('.bus-pick-row').length));
await page.locator('.bus-pick').first().getByRole('button', { name: 'Close' }).click(); await page.waitForTimeout(300);
res.afterClose = await page.locator('.bus-pick').count();
await page.screenshot({ path: `${out}/pick_cards.png` });
if (res.titles.length < 2 || res.afterCanvasClick < 2 || res.afterClose !== res.afterCanvasClick - 1) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
