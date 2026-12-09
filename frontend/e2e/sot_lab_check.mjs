// SOT lab (30 Nov 2026, was the Rate lab): pick an SOT shock, response charts of both runs; competitor on; show on canvas.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
const res = { rateLab: await page.getByRole('button', { name: 'Rate lab' }).count() };
await page.getByRole('button', { name: 'Open panel' }).click(); await page.waitForTimeout(400);  // the labs are in the panel (9 Dec 2026)
await page.getByRole('button', { name: 'SOT lab' }).click(); await page.waitForSelector('.rate-lab');
for (const [i, n] of [[0, 'Parallel up'], [1, 'Parallel down'], [4, 'Short up']]) {
  await page.locator('.lab-presets button').nth(i).click(); await page.waitForTimeout(8000);
  res[n] = { cards: await page.locator('.lab-card').count(), story: (await page.locator('.lab-story').innerText()).slice(0, 90) };
  if (res[n].cards < 8 || !res[n].story.includes('After 1 year')) fail.push(['shock', n, res[n]]);
}
await page.screenshot({ path: `${out}/sot_lab.png` });
await page.getByRole('group', { name: 'Competitor' }).getByRole('button', { name: 'Open loop' }).click(); await page.waitForTimeout(8000);
res.compCards = await page.locator('.lab-card').count();
await page.getByRole('button', { name: 'Show on the canvas' }).click(); await page.waitForTimeout(9000);
res.caption = (await page.locator('.story-caption').innerText().catch(() => '')).slice(0, 60);
res.shockSelect = await page.getByRole('combobox', { name: 'Rate shock (SOT)' }).inputValue();
if (res.rateLab || res.compCards < 10 || !res.caption.includes('SOT shock') || res.shockSelect !== 'short_up') fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
