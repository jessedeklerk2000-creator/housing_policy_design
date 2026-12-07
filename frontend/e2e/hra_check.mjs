// Mortgage interest deduction (7 Dec 2026): the Government panel's deduction rate runs in a calm economy and reaches the bank books
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2000);
const idle = async () => { await page.waitForTimeout(800); await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 180000 }); await page.waitForTimeout(2500); };
await page.getByRole('button', { name: 'Open scenario panel' }).click(); await page.waitForTimeout(500);
const slider = page.getByRole('slider', { name: 'Deduction rate' });
if (!(await slider.count())) fail.push('no deduction slider');
await slider.evaluate(el => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, '-37'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
await idle();
const ptxt = await page.locator('.bank-scen').innerText();
await page.getByRole('button', { name: 'Close scenario panel' }).count();
const click = async name => { await page.getByRole('button', { name, exact: true }).first().dispatchEvent('click'); await page.waitForTimeout(900); };
await click('Expand My Bank'); await click('Expand Treasury'); await click('Expand Accounting'); await click('Expand Metrics'); await click('Expand Income statement'); await click('Expand Balance sheet');
const rows = ['Tier 1 capital ratio', 'Net interest income', 'Mortgages', 'House price'];
for (const n of rows) { const r = page.locator('.stmt-row', { hasText: n }).first(); if (await r.count()) await r.locator('.stmt-val').dispatchEvent('click'); else fail.push('no row ' + n); }
await page.waitForTimeout(800);
const cards = page.locator('.stmt-plot-card'), n = await cards.count(), labels = [];
for (let i = 0; i < n; i++) { labels.push((await cards.nth(i).innerText()).split('\n')[0]); const svg = await cards.nth(i).locator('svg').evaluate(el => el.outerHTML.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" style="background:#fff;font:10px sans-serif"')); const p2 = await browser.newPage({ viewport: { width: 340, height: 100 } }); await p2.setContent(svg); await p2.screenshot({ path: `${out}/hra_plot_${i}.png` }); await p2.close(); }
await page.locator('.bus-canvas').screenshot({ path: `${out}/hra_canvas.png` });
if (!ptxt.includes('0% (-37 pp)')) fail.push('slider label: ' + ptxt.match(/Deduction rate[^\n]*\n[^\n]*/)?.[0]);
console.log(JSON.stringify({ fail, labels, errors })); await browser.close();
