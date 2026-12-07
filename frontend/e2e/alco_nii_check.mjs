// ALCO (4 Dec 2026): the CEO's panel moved into the ALCO box; My Bank's desk can steer on net interest income
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2000);
const click = async name => { await page.getByRole('button', { name, exact: true }).first().dispatchEvent('click'); await page.waitForTimeout(900); };
await click('Expand My Bank');
const ceo = await page.getByRole('button', { name: 'Expand CEO', exact: true }).count();
await click('Expand Treasury'); await click('Expand ALCO');
const panel = page.locator('.ceo-panel').first(); const hasPanel = await panel.count();
await panel.getByRole('button', { name: 'Net interest income' }).click(); await page.waitForTimeout(300);
await panel.getByRole('button', { name: 'Closed loop' }).click(); await page.waitForTimeout(300);
await panel.getByRole('button', { name: 'Historical shocks' }).count();
await panel.locator('.segmented[aria-label="Historical shocks"] button', { hasText: 'On' }).click(); await page.waitForTimeout(300);
await panel.getByRole('button', { name: 'Build' }).click(); await page.waitForTimeout(1500);
await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 180000 }); await page.waitForTimeout(3000);
const ptxt = await panel.innerText();
await click('Expand ALM Desk'); await click('Expand Accounting'); await click('Expand Metrics'); await click('Expand Income statement');
const desk = page.locator('.nii-desk').first(); const dtxt = (await desk.count()) ? await desk.innerText() : '';
await page.locator('.bus-canvas .react-flow__controls-fitview').dispatchEvent('click'); await page.waitForTimeout(900);
await page.locator('.bus-canvas').screenshot({ path: `${out}/alco_nii.png` });
for (const n of ['Net interest income', 'Tier 1 capital ratio']) await page.locator('.stmt-row', { hasText: n }).first().locator('.stmt-val').dispatchEvent('click');
await page.waitForTimeout(800);
const cards = page.locator('.stmt-plot-card'), n = await cards.count(), labels = [];
for (let i = 0; i < n; i++) { labels.push(await cards.nth(i).innerText()); const svg = await cards.nth(i).locator('svg').evaluate(el => el.outerHTML.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" style="background:#fff;font:10px sans-serif"')); const p2 = await browser.newPage({ viewport: { width: 340, height: 100 } }); await p2.setContent(svg); await p2.screenshot({ path: `${out}/alco_nii_plot_${i}.png` }); await p2.close(); }
if (ceo) fail.push('CEO block still there'); if (!hasPanel) fail.push('no ALCO panel'); if (!dtxt.includes('NII target')) fail.push('no NII desk');
console.log(JSON.stringify({ fail, ptxt: ptxt.slice(0, 500), dtxt, labels, errors })); await browser.close();
