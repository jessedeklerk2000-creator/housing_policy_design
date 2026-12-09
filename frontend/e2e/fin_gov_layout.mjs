// Layout of 9 Dec 2026: Government (CBS, Housing ministry, Tax administration) and Financial market (Securities market,
// Bond market) above the Loans line; Other banks beside the Central bank. Shots: lay_closed.png, lay_open.png
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? '.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1800, height: 1100 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2500);
const exp = async n => { const b = page.getByRole('button', { name: 'Expand ' + n }).first(); if (!(await b.count())) { fail.push('no ' + n); return; } await b.dispatchEvent('click'); await page.waitForTimeout(700); };
const fit = async () => { await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(900); };
if (await page.getByRole('button', { name: 'Expand Financial sector' }).count()) fail.push('Financial sector still there');
const cbs0 = await page.locator('.bus-wires title', { hasText: 'into the CBS' }).count(); if (cbs0) fail.push('CBS lines drawn while the CBS is closed');
await fit(); await page.screenshot({ path: `${out}/lay_closed.png` });
await exp('Government'); await exp('Statistics office (CBS)'); await exp('Financial market'); await exp('Securities market');
const cbs1 = await page.locator('.bus-wires title', { hasText: 'into the CBS' }).count(); if (cbs1 !== 2) fail.push('CBS inputs: ' + cbs1);
await fit(); await page.screenshot({ path: `${out}/lay_open.png` });
console.log(JSON.stringify({ fail, errors })); await browser.close();
