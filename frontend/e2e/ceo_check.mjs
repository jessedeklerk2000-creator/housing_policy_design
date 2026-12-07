// CEO blocks (30 Nov 2026): both CEOs open with their + like the other blocks; raising My Bank's Tier 1 target moves the
// target of the run; the historical-shocks switch turns Covid, the crisis and the historical income path off.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: /^Step 6:/ }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: 'Leave the tour' }).click();  /* tour step 4: the competitor in the circuit */ await page.waitForTimeout(7000);
await page.getByRole('button', { name: 'Expand My Bank' }).click().catch(() => {}); await page.waitForTimeout(1500);
const res = {};
await page.getByRole('button', { name: 'Expand Treasury' }).first().click(); await page.waitForTimeout(1000); await page.getByRole('button', { name: 'Expand ALCO' }).first().click();  /* ALCO (4 Dec 2026) */ await page.waitForTimeout(800);
res.panel = await page.locator('.ceo-panel').count();
const t1row = page.locator('.ceo-panel .ceo-row').filter({ hasText: 'Tier 1 target' }).first();
const before = await t1row.innerText();
for (let i = 0; i < 4; i++) { await page.getByRole('button', { name: 'Tier 1 target higher' }).first().click(); await page.waitForTimeout(150); }
await page.waitForTimeout(9000);
res.t1 = [before.replace(/\n/g, ' '), (await t1row.innerText()).replace(/\n/g, ' ')];
await page.getByRole('group', { name: 'Historical shocks' }).first().getByRole('button', { name: 'Off' }).click(); await page.waitForTimeout(9000);
res.shocksOff = await page.getByRole('group', { name: 'Historical shocks' }).first().getByRole('button', { name: 'Off' }).getAttribute('aria-pressed');
res.crisisArrow = await page.locator('text=d · financial crisis').count();
await page.screenshot({ path: `${out}/ceo_me.png` });
// the feedback switch on the e line: open the competitor's loop, its desk turns grey
await page.locator('.fb-switch').last().dispatchEvent('click'); await page.waitForTimeout(8000);
res.deskOpen = await page.locator('.desk-open').count();
{ if (!(await page.locator('.ceo-panel').count() > 1)) { const t = page.getByRole('button', { name: 'Expand Treasury' }); if (await t.count()) { await t.last().click(); await page.waitForTimeout(1000); } const b = page.getByRole('button', { name: 'Expand ALCO' }); if (await b.count()) await b.last().click(); } }  /* step 6 may open the competitor's CEO itself (3 Dec 2026) */ await page.waitForTimeout(800);
res.panels = await page.locator('.ceo-panel').count();
await page.screenshot({ path: `${out}/ceo_comp.png` });
if (res.panel < 1 || !res.t1[1].includes('+1.00') || res.shocksOff !== 'true' || res.crisisArrow || res.panels !== 2 || res.deskOpen !== 1) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
