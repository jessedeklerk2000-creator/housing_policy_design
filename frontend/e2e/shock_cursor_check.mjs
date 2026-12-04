// choosing a rate shock in the toolbar leaves the cursor where it is: the run starts at the beginning (4 Dec 2026)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
const slider = page.locator('input[type=range]').first();
await slider.evaluate(el => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, '5'); el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(500); const before = await page.locator('.bus-time span').first().innerText();
await page.getByLabel('Rate shock (SOT)').selectOption('short_up');
await page.waitForTimeout(1500); await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 }); await page.waitForTimeout(1500);
const after = await page.locator('.bus-time span').first().innerText();
console.log(JSON.stringify({ before, after, fail: after === before ? [] : ['cursor moved ' + before + ' -> ' + after], errors })); await browser.close();
