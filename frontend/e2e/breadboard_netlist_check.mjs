// The bank breadboard shows the netlist lines that were simulated (7 Dec 2026), and a savings card shows the SPICE port current
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2000);
const exp = async n => { await page.getByRole('button', { name: `Expand ${n}` }).first().dispatchEvent('click'); await page.waitForTimeout(1200); };
await exp('My Bank'); await exp('Banking Operations');
const titles = await page.evaluate(() => [...document.querySelectorAll('.bus-circuit title')].map(t => t.textContent ?? ''));
for (const want of ['B2 0 N011 I=5*I(bk_rs)/', 'B§Mortgage_interest N007 0 I=I(Mortgage_debt)*I(Mortgage_rate_ALM)', 'B§bk_Dep 0 0 I=', 'Drawn as a capacitor']) if (!titles.some(t => t.includes(want))) fail.push('no title with ' + want);
await page.evaluate(() => { const t = [...document.querySelectorAll('.bus-wires title')].find(x => x.textContent === 'Deposits (€): click to plot its flows'); t?.parentElement?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
await page.waitForTimeout(800);
const flowHit = await page.evaluate(() => { const t = [...document.querySelectorAll('.bus-wires title')].find(x => (x.textContent ?? '').startsWith('Savings: click')); t?.parentElement?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return !!t; });
await page.waitForTimeout(800);
const cards = await page.locator('.bus-pick').allInnerTexts();
const sav = cards.find(c => c.startsWith('Savings')) ?? ''; if (flowHit && (sav.includes('SPICE') || sav.split('model units').length > 2)) fail.push('savings card shows more than its one plot: ' + sav.slice(0, 120));
console.log(JSON.stringify({ fail, errors, titles: titles.filter(t => t.includes('Netlist')).length, flowHit }));
await browser.close();
