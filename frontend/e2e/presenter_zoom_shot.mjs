// Presenter tour (9 Dec 2026): zoom per step once set up, no automatic playback (▶ is the presenter's), shots of a few steps
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? '.', want = [3, 7, 9, 11, 13];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } }); const errors = [], res = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?welcome=0'); await page.waitForSelector('.react-flow', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Presenter tour' }).dispatchEvent('click');
const zoom = () => page.evaluate(() => { const v = document.querySelector('.react-flow__viewport'); const m = v && getComputedStyle(v).transform.match(/matrix\(([^,]+)/); return m ? +(+m[1]).toFixed(2) : null; });
for (let i = 1; i <= 15; i++) {
  const t0 = Date.now(); let played = false;
  while (Date.now() - t0 < 90000) { await page.waitForTimeout(1000); if (await page.locator('button.play[aria-label*="Pause" i], button.play.playing').count()) played = true;
    const txt = await page.locator('.guide-bar .tour-text').innerText().catch(() => ''); if (!txt.includes('setting up the canvas') && !(await page.locator('[aria-label="Running"]').count())) break; }
  await page.waitForTimeout(2200);
  const z = await zoom(); res.push({ step: i, zoom: z, secs: Math.round((Date.now() - t0) / 1000), played, cards: await page.locator('.pin-card').count() });
  if (want.includes(i)) await page.screenshot({ path: `${out}/pz_${i}.png` });
  if (i < 15) { await page.getByRole('button', { name: 'Next' }).click({ timeout: 90000 }); await page.waitForTimeout(400); }
}
console.log(JSON.stringify({ errors, res })); await browser.close();
