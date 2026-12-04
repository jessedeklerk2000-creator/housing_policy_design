// Compare (30 Nov 2026): the compare button in the competitor's Accounting puts My Bank's series next to the competitor's
// in a plotted statement line; competitor firm credit: its firm-loan line is on the balance sheet.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: /^Step 6:/ }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: 'Leave the tour' }).click();  /* tour step 4: the competitor in the circuit */ await page.waitForTimeout(7000);
const res = {};
{ const cb = page.getByRole('button', { name: 'Compare the banks in the plots' }); if (await cb.count()) await cb.first().click(); }  /* tour step 6 may already compare (3 Dec 2026) */ await page.waitForTimeout(500);
{ const eb = page.getByRole('button', { name: 'Expand Balance sheet' }); if (await eb.count()) { await eb.last().dispatchEvent('click'); await page.waitForTimeout(1200); } }  /* step 6 opens the metrics (3 Dec 2026) */
const bal = page.locator('.bus-stmt-body').filter({ hasText: 'Loans to firms' }).last();
res.firmLine = await bal.count();
await bal.locator('.stmt-row').filter({ hasText: 'Mortgages' }).first().locator('.stmt-val').click({ force: true }); await page.waitForTimeout(800);
const card = bal.locator('.stmt-plot-card').first();
res.lines = await card.locator('polyline').count();
res.legend = await card.locator('small').innerText().catch(() => '');
await page.locator('.bus-canvas').screenshot({ path: `${out}/compare.png` });
await card.screenshot({ path: `${out}/compare_card.png` }).catch(() => {});
// compare on a single plot card (30 Nov 2026): header compare off, then the card's own ⇄ compare
await page.getByRole('button', { name: 'Stop comparing the banks' }).first().click(); await page.waitForTimeout(400);
res.linesOff = await card.locator('polyline').count();
await card.getByRole('button', { name: /^Compare Mortgages/ }).click(); await page.waitForTimeout(400);
res.linesCard = await card.locator('polyline').count();
if (res.linesOff !== 2 || res.linesCard < 4) fail.push(['card compare', res]);
if (!res.firmLine || res.lines < 4 || !res.legend.includes('My Bank') || !res.legend.includes('Competitor')) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
