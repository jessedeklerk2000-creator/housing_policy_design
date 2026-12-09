// Presenter tour (9 Dec 2026): the guided tour's steps without pop-ups and without automatic actions (Jesse: 'let me do
// all the stuff'). Each step loads its scenario and cards and then waits: no zoom change, no run, no pop-up. The ‹ ›
// buttons step through the step's texts.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1430, height: 782 } }); const errors = [], fail = [], steps = []; page.on('pageerror', e => errors.push(String(e)));
const zoom = () => page.evaluate(() => { const v = document.querySelector('.react-flow__viewport'); const m = v && getComputedStyle(v).transform.match(/matrix\(([^,]+)/); return m ? +(+m[1]).toFixed(2) : null; });
await page.goto('http://127.0.0.1:8001/?welcome=0'); await page.waitForSelector('.react-flow', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Presenter tour' }).dispatchEvent('click');
for (let i = 0; i < 15; i++) {
  const t0 = Date.now();
  while (Date.now() - t0 < 60000 && (await page.locator('[aria-label="Running"]').count())) await page.waitForTimeout(500);
  await page.waitForTimeout(2500); const z0 = await zoom(); await page.waitForTimeout(4000); const z1 = await zoom();
  const title = (await page.locator('.guide-bar .tour-text strong').innerText().catch(() => '')).trim();
  const coach = await page.locator('.coach, .coach-ring').count(), running = await page.locator('[aria-label="Running"]').count();
  steps.push({ title, z0, z1, coach, running, cards: await page.locator('.pin-card').count() });
  if (coach) fail.push(`pop-up in step ${i + 1}`); if (z0 !== z1) fail.push(`step ${i + 1} zoomed by itself`); if (running) fail.push(`step ${i + 1} runs by itself`);
  if (i < 14) { await page.getByRole('button', { name: 'Next', exact: true }).click({ timeout: 90000 }); await page.waitForTimeout(400); }
}
console.log(JSON.stringify({ fail, errors, steps })); await browser.close();
