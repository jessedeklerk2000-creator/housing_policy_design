// 2 Dec 2026: after Build the cursor starts at the first year; the competitor has its own Mortgage portfolio box.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
const slider = page.locator('input[type=range]').first(), res = {};
res.before = await slider.inputValue();
await page.getByRole('button', { name: 'Expand My Bank' }).first().click(); await page.waitForTimeout(1000);
await page.getByRole('button', { name: 'Expand Treasury' }).first().click(); await page.waitForTimeout(1000); await page.getByRole('button', { name: 'Expand ALCO' }).first().click();  /* the CEO panel moved into the ALCO (4 Dec 2026) */ await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Mortgage rate lower' }).first().click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Build', exact: true }).first().click();
await page.waitForTimeout(1000); await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 }); await page.waitForTimeout(800);
res.afterBuild = await slider.inputValue(); res.year = await page.locator('.bus-tools, .bus-toolbar').first().innerText().catch(() => '');
if (res.afterBuild !== '0') fail.push('cursor not at the start after Build');
// competitor on, open its Treasury and its Mortgage portfolio
await page.getByRole('group', { name: 'Competitor in the market' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(9000);
await page.getByRole('button', { name: 'Expand Competitor bank' }).first().click().catch(() => {}); await page.waitForTimeout(1000);
await page.getByRole('button', { name: 'Expand Treasury' }).last().click(); await page.waitForTimeout(1000);
const n = await page.getByRole('button', { name: 'Expand Mortgage portfolio' }).count();
await page.getByRole('button', { name: 'Expand Mortgage portfolio' }).last().click(); await page.waitForTimeout(1200);
res.portBoxes = n; res.compBody = (await page.locator('.port-body').last().innerText()).slice(0, 3000);
if (!/Switching in at the reset/.test(res.compBody)) fail.push('no competitor portfolio body');
await page.locator('.port-body').last().screenshot({ path: `${out}/comp_port.png` }).catch(() => {});
console.log(JSON.stringify({ fail, res, errors })); await browser.close();
