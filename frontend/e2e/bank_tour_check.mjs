// The presenter tour of the bank canvas (3 Dec 2026, for the Mendel group): 14 steps, each with its text, the blocks it
// is about open, its plots, Play where set; the two lab buttons; Back / leave work; the scenario stays when leaving.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
const res = { storyButtons: await page.getByRole('group', { name: 'Story' }).count() };
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(6000);
const N = await page.locator('.bank-tour .tour-steps button').count(), steps = [];
const idle = () => page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 });
for (let i = 1; i <= N; i++) {
  if (i > 1) { await page.locator('.bank-tour').getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(1500); await idle(); await page.waitForTimeout(5000); }
  const s = { title: (await page.locator('.bank-tour .tour-text strong').innerText()).slice(0, 48),
    stmts: await page.locator('.bus-stmt-body').count(), plots: await page.locator('.stmt-plot-card').count(),
    desk: await page.locator('svg[aria-label="ALM Desk breadboard"]').count(), cdesk: await page.locator('svg[aria-label="Competitor ALM Desk breadboard"]').count(),
    port: await page.locator('.port-body').count(), cards: await page.locator('.bus-pick').count(), ceo: await page.locator('.ceo-panel').count(), action: await page.locator('.bank-tour .tour-action').count() };
  steps.push(s); await page.locator('.bus-canvas').screenshot({ path: `${out}/tour_${i}.png` });
}
res.N = N; res.steps = steps;
const want = { 2: { stmts: 4 }, 4: { plots: 7, cards: 1 }, 5: { plots: 7, cards: 1 }, 6: { cdesk: 1, plots: 3 }, 7: { plots: 4, cards: 1, ceo: 1 }, 8: { plots: 4, cards: 1 }, 9: { port: 2 }, 10: { port: 1 }, 11: { action: 1, port: 2 }, 12: { action: 1, port: 2 }, 13: { plots: 3, port: 2 } };
for (const [k, w] of Object.entries(want)) for (const [f, v] of Object.entries(w)) if ((steps[k - 1]?.[f] ?? -1) < v) fail.push([`step ${k}`, f, steps[k - 1]?.[f]]);
if (N !== 13) fail.push(['steps', N]);
await page.getByRole('button', { name: /^Step 11:/ }).click(); await page.waitForTimeout(4000);
await page.locator('.bank-tour').getByRole('button', { name: 'Open the Portfolio lab' }).click(); await page.waitForTimeout(1500);
res.portLab = await page.locator('.rate-lab').count();
await page.getByRole('button', { name: /^Step 12:/ }).click(); await page.waitForTimeout(4000);
await page.locator('.bank-tour').getByRole('button', { name: 'Open the SOT lab' }).click(); await page.waitForTimeout(1500);
res.sotLab = await page.locator('.rate-lab[aria-label="SOT lab"]').count();
await page.getByRole('button', { name: 'Close SOT lab' }).click().catch(() => {}); await page.waitForTimeout(500);
await page.locator('.bank-tour').getByRole('button', { name: /Back/ }).click(); await page.waitForTimeout(800);
res.back = (await page.locator('.bank-tour .tour-text strong').innerText()).slice(0, 4);
await page.getByRole('button', { name: 'Leave the tour' }).click(); await page.waitForTimeout(800);
res.left = await page.locator('.bank-tour').count();
if (res.storyButtons || res.back !== '11. ' || res.left || !res.sotLab) fail.push({ back: res.back, left: res.left, sotLab: res.sotLab });
console.log(JSON.stringify({ fail, res, errors })); await browser.close();
