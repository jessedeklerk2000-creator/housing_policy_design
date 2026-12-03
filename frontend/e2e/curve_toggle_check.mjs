// The rates charts are an option (30 Nov 2026): off by default; the chart button next to the + shows them, for My Bank
// (closed and open) and for the competitor.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(1500);
const n = () => page.locator('.bank-curve').count(), res = { start: await n() };
await page.getByRole('button', { name: "Show My Bank's rates chart" }).click(); await page.waitForTimeout(700); res.mine = await n();
await page.locator('.bus-canvas').screenshot({ path: `${out}/curve_closed.png` });
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: /^Step 6:/ }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: 'Leave the tour' }).click();  /* tour step 4: the competitor in the circuit */ await page.waitForTimeout(7000);
res.afterStory = await n();  // a story step resets the open blocks
await page.getByRole('button', { name: "Show the competitor's rates chart" }).click(); await page.waitForTimeout(700);
await page.getByRole('button', { name: "Show My Bank's rates chart" }).click(); await page.waitForTimeout(700); res.both = await n();
res.title = await page.locator('.bank-curve b').allInnerTexts();
await page.getByRole('button', { name: "Hide My Bank's rates chart" }).click(); await page.waitForTimeout(700); res.compOnly = await n();
await page.locator('.bus-canvas').screenshot({ path: `${out}/curve_comp.png` });
if (res.start !== 0 || res.mine !== 1 || res.afterStory !== 0 || res.both !== 2 || res.compOnly !== 1 || !res.title.includes("Competitor's rates")) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
