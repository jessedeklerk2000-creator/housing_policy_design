// Rent on both sides (7 Dec 2026): the Rent bus card plots what households pay (net of subsidy) and what housing
// investors receive (gross); a subsidy step in the scenario panel separates them
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Open scenario panel' }).click(); await page.waitForTimeout(400);
await page.locator('.scen-compact .scen-row', { hasText: 'Shocks' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(600);  // shocks start off (9 Dec 2026)
await page.getByRole('combobox', { name: 'Subsidy' }).selectOption('step');   // a step of -20 (9 Dec 2026: no Type picker)
await page.waitForTimeout(800); await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 180000 }); await page.waitForTimeout(1500);
const ptxt = await page.locator('.bank-scen').innerText(); if (!/Subsidy change\s*−?-?6/.test(ptxt)) fail.push('step label: ' + ptxt.slice(0, 200));
const ok = await page.evaluate(() => { const t = [...document.querySelectorAll('.bus-wires title')].find(x => x.textContent === 'Rent (€): click to plot its flows'); t?.parentElement?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return !!t; }); if (!ok) fail.push('no rent rail');
await page.waitForTimeout(800);
const card = page.locator('.bus-pick').last(), txt = await card.innerText().catch(() => '');
for (const s of ['Rent households pay', 'Gross rent housing investors receive', 'Imputed rent owners pay', 'Gross imputed rent']) if (!txt.includes(s)) fail.push('card lacks ' + s);
await card.screenshot({ path: `${out}/rent_card.png` }).catch(() => {});
console.log(JSON.stringify({ fail, errors })); await browser.close();
