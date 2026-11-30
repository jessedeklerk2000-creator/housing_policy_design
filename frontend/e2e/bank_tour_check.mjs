// The guided tour of the bank canvas (30 Nov 2026; replaces the story buttons): eight steps, each with its text and the
// blocks it is about open; Next / Back / leave work; the scenario stays when leaving.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
const res = { storyButtons: await page.getByRole('group', { name: 'Story' }).count() };
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(6000);
const steps = [];
for (let i = 1; i <= 7; i++) {
  if (i > 1) { await page.locator('.bank-tour').getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(8000); }
  const s = { title: (await page.locator('.bank-tour .tour-text strong').innerText()).slice(0, 40),
    stmts: await page.locator('.bus-stmt-body').count(), desk: await page.locator('svg[aria-label="ALM Desk breadboard"]').count(),
    comp: await page.locator('.bus-comp.open').count(), cmp: await page.locator('.cmp-btn.on').count(), sot: await page.locator('.sot-card').count(),
    deskOpen: await page.locator('.desk-open').count(), ceo: await page.locator('.ceo-panel').count(), plots: await page.locator('.stmt-plot-card').count() };
  steps.push(s); await page.locator('.bus-canvas').screenshot({ path: `${out}/tour_${i}.png` });
}
res.steps = steps;
// plots close on a new step: open a meter card, go to the next step, it is gone (30 Nov 2026)
await page.getByRole('button', { name: /^Step 1:/ }).click(); await page.waitForTimeout(3000);
await page.locator('.bus-over g').filter({ has: page.locator('title', { hasText: 'Flow f at the cursor' }) }).first().dispatchEvent('click'); await page.waitForTimeout(300);
res.cardBefore = await page.locator('.bus-pick').count();
await page.locator('.bank-tour').getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(3000);
res.cardAfter = await page.locator('.bus-pick').count();
if (res.cardBefore !== 1 || res.cardAfter !== 0) fail.push(['plots close', res.cardBefore, res.cardAfter]);
await page.getByRole('button', { name: /^Step 6:/ }).click(); await page.waitForTimeout(6000);
for (let c = 0; c < 2; c++) { await page.locator('.ceo-panel').last().getByRole('button', { name: 'Mortgage rate higher' }).click(); await page.waitForTimeout(300); }
await page.waitForTimeout(8000);
res.compRate = (await page.locator('.ceo-panel').last().locator('.ceo-row').filter({ hasText: 'Mortgage rate' }).first().innerText()).replace(/\n/g, ' ');
await page.locator('.bus-canvas').screenshot({ path: `${out}/tour_6_after.png` });
if (!res.compRate.includes('+0.50 pp')) fail.push(['clicks', res.compRate]);
await page.getByRole('button', { name: /^Step 7:/ }).click(); await page.waitForTimeout(4000);
await page.locator('.bank-tour').getByRole('button', { name: 'Open the SOT lab' }).click(); await page.waitForTimeout(1500);
res.sotLab = await page.locator('.rate-lab[aria-label="SOT lab"]').count();
await page.getByRole('button', { name: 'Close SOT lab' }).click(); await page.waitForTimeout(500);
if (res.sotLab !== 1) fail.push(['sot lab from the tour', res.sotLab]);
const ok = steps[1].stmts >= 2 && steps[2].desk === 1 && steps[3].comp === 1 && steps[4].ceo === 1 && steps[5].cmp >= 1 && steps[5].ceo === 2 && steps[5].plots >= 3 && steps[6].sot === 1;
await page.locator('.bank-tour').getByRole('button', { name: 'Back', exact: true }).click(); await page.waitForTimeout(1500);
res.back = (await page.locator('.bank-tour .tour-text strong').innerText()).slice(0, 3);
await page.getByRole('button', { name: 'Leave the tour' }).click(); await page.waitForTimeout(800);
res.left = await page.locator('.bank-tour').count();
if (res.storyButtons || !ok || res.back !== '6. ' || res.left) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
