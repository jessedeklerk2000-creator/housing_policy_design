// Metrics plots (4 Dec 2026): Tier 1 and NSFR show the ALCO target as a dashed line, no regulatory minimum line
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2000);
const t = page.getByText('Feedback on (closed loop)').first(); if (await t.count()) { await t.click(); await page.waitForTimeout(300); }
const b = page.getByRole('button', { name: /^Build/ }).first(); if (await b.count() && await b.isEnabled()) await b.click();
await page.waitForTimeout(1500); await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 }); await page.waitForTimeout(2500);
const click = async name => { await page.getByRole('button', { name, exact: true }).dispatchEvent('click'); await page.waitForTimeout(800); };
await click('Expand My Bank'); await click('Expand Treasury'); await click('Expand Accounting'); await click('Expand Metrics');
const key = page.locator('.bus-stmt-body').last();
for (const n of ['Tier 1 capital ratio', 'Net stable funding ratio']) await page.locator('.stmt-row', { hasText: n }).first().locator('.stmt-val').dispatchEvent('click');
await page.waitForTimeout(800);
const cards = page.locator('.stmt-plot-card'); const n = await cards.count();
const txt = n ? await cards.allInnerTexts() : [];
for (let i = 0; i < n; i++) { const svg = await cards.nth(i).locator('svg').evaluate(el => el.outerHTML.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" style="background:#fff;font:10px sans-serif"')); const p2 = await browser.newPage({ viewport: { width: 340, height: 100 } }); await p2.setContent(svg); await p2.screenshot({ path: `${out}/target_line_${i}.png` }); await p2.close(); }
const hasTarget = await page.locator('.stmt-plot-card text', { hasText: 'target' }).count(), hasMin = await page.locator('.stmt-plot-card text', { hasText: 'minimum' }).count();
if (n !== 2 || hasTarget !== 2 || hasMin) fail.push({ n, hasTarget, hasMin });
console.log(JSON.stringify({ fail, txt, errors })); await browser.close();
