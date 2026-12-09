// Close all also closes the plot cards; the time cursor starts at year 0 after a run (Jesse, 9 Dec 2026)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2500);
const year = await page.locator('input[type="range"]').first().inputValue(); if (year !== '0') fail.push('cursor not at the start: ' + year);
await page.evaluate(() => { const t = [...document.querySelectorAll('.bus-wires title')].find(x => (x.textContent ?? '').startsWith('Securities bought: click')); t?.parentElement?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
await page.waitForTimeout(600); const before = await page.locator('.bus-pick').count(); if (!before) fail.push('no card opened');
await page.getByRole('button', { name: 'Close all' }).click(); await page.waitForTimeout(800);
const after = await page.locator('.bus-pick').count(); if (after) fail.push('cards stay open after Close all');
console.log(JSON.stringify({ fail, errors, year, before, after })); await browser.close();
