// Presenter tour (9 Dec 2026): the guided tour's steps without pop-ups. Each step sets up its canvas by itself (the
// guide's own 'Show me' actions); Next moves on. Checks: no coach bubble, every step finishes setting up, no page errors.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? '.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = [], steps = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?welcome=0'); await page.waitForSelector('.react-flow', { timeout: 90000 }); await page.waitForTimeout(2000);
const close = page.getByRole('button', { name: /close|explore/i }).first(); if (await page.locator('.welcome').count()) await close.click().catch(() => {});
await page.getByRole('button', { name: 'Presenter tour' }).dispatchEvent('click');
for (let i = 0; i < 15; i++) {
  const t0 = Date.now(); let ready = false;
  while (Date.now() - t0 < 90000) { await page.waitForTimeout(1000);
    const txt = await page.locator('.guide-bar .tour-text').innerText().catch(() => '');
    if (!txt.includes('setting up the canvas') && !(await page.locator('[aria-label="Running"]').count())) { ready = true; break; } }
  const title = (await page.locator('.guide-bar .tour-text strong').innerText().catch(() => '')).trim();
  const coach = await page.locator('.coach, .coach-ring').count();
  steps.push({ title, ready, secs: Math.round((Date.now() - t0) / 1000), coach, cards: await page.locator('.pin-card').count() });
  if (coach) fail.push(`pop-up in step ${i + 1}`); if (!ready) fail.push(`step ${i + 1} not set up in 90 s`);
  if (i === 0 || i === 2 || i === 8) await page.screenshot({ path: `${out}/present_${i + 1}.png` });
  if (i < 14) { await page.getByRole('button', { name: 'Next' }).click(); await page.waitForTimeout(500); }
}
console.log(JSON.stringify({ fail, errors, steps }, null, 0)); await browser.close();
