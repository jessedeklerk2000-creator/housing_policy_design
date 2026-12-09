// The Shocks switch (Jesse, 9 Dec 2026): on, nothing is active until picked; a subsidy step back at 0 keeps it open
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Open scenario panel' }).click(); await page.waitForTimeout(400);
if (await page.getByRole('combobox', { name: 'Covid' }).count()) fail.push('shocks open at the start');
await page.locator('.scen-compact .scen-row', { hasText: 'Shocks' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(600);
const crisis = await page.getByRole('combobox', { name: 'Financial crisis' }).inputValue(), covid = await page.getByRole('combobox', { name: 'Covid' }).inputValue();
if (crisis !== 'none' || covid !== 'none') fail.push(`switched on with shocks active: crisis ${crisis}, covid ${covid}`);
if (await page.getByRole('combobox', { name: 'Type' }).count()) fail.push('the Type picker is still there');
await page.getByRole('combobox', { name: 'Subsidy' }).selectOption('step'); await page.waitForTimeout(400);
const slider = page.locator('.bank-scen input[type="range"]').first();
const setV = v => slider.evaluate((el, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
await setV('-20'); await page.waitForTimeout(400); await setV('0'); await page.waitForTimeout(600);
if (!(await page.getByRole('combobox', { name: 'Covid' }).count())) fail.push('the panel closed when the step went back to 0');
console.log(JSON.stringify({ fail, errors })); await browser.close();
