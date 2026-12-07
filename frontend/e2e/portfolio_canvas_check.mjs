// Mortgage portfolio box in Treasury (2 Dec 2026): open My Bank -> Treasury -> Mortgage portfolio; the side panel values
// the book at the cursor (coupled, frequency response); a CEO mortgage-rate cut changes the box's numbers.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
for (const n of ['My Bank', 'Treasury', 'Mortgage portfolio']) { await page.getByRole('button', { name: `Expand ${n}` }).first().click(); await page.waitForTimeout(1200); }
const res = {};
// cursor to about 2000 (model year 4)
const slider = page.locator('.bus-tools-slot input[type=range], input[type=range]').first();
const max = Number(await slider.getAttribute('max'));
await slider.evaluate((el, v) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, String(v)); el.dispatchEvent(new Event('input', { bubbles: true })); }, Math.round(max * 6 / 29));
await page.waitForTimeout(800);
res.box0 = await page.locator('.bus-port .block-head, .bus-port').first().innerText();
await page.waitForSelector('.port-panel .lab-table', { timeout: 90000 });
res.panel0 = await page.locator('.port-panel .lab-story').innerText();
res.freq = await page.locator('.port-panel figcaption, .port-panel .chart').count();
await page.screenshot({ path: `${out}/portfolio_canvas.png` });
// CEO: mortgage rate -1 pp
await page.getByRole('button', { name: 'Expand ALCO' }).first().click();  /* ALCO (4 Dec 2026) */ await page.waitForTimeout(800);
for (let i = 0; i < 4; i++) { await page.getByRole('button', { name: 'Mortgage rate lower' }).first().click(); await page.waitForTimeout(150); }
// staged until Build (2 Dec 2026): Play is disabled while the change is not built
res.playDisabledBeforeBuild = await page.getByRole('button', { name: 'Play through time' }).isDisabled();
if (!res.playDisabledBeforeBuild) fail.push('play enabled before build');
await page.getByRole('button', { name: 'Build', exact: true }).first().click();
await page.waitForFunction(() => { const b = document.querySelector('[aria-label="Play through time"]'); return b && !b.disabled; }, null, { timeout: 90000 });
await page.waitForTimeout(6000);
await page.waitForFunction(p0 => { const e = document.querySelector('.port-panel .lab-story'); return e && e.textContent !== p0; }, res.panel0, { timeout: 90000 }).catch(() => fail.push('panel did not update'));
res.panel1 = await page.locator('.port-panel .lab-story').innerText().catch(() => '');
await page.waitForTimeout(3000); res.box1 = await page.locator('.bus-port').first().innerText();
if (res.box0 === res.box1) fail.push('box did not change with the CEO step');
await page.screenshot({ path: `${out}/portfolio_canvas_ceo.png` });
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
