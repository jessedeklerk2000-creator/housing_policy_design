import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(1500);
for (let i = 0; i < 6; i++) { await page.getByRole('button', { name: 'Next' }).click(); await page.waitForTimeout(2500); }
await page.waitForTimeout(12000); await page.screenshot({ path: 'e2e/shots/tour_step7.png' });
console.log(JSON.stringify({ title: await page.locator('.tour-bar h4, .tour-bar b, .tour-nav').first().innerText().catch(() => ''), plots: await page.locator('.stmt-plot').count(), errors }));
await browser.close();
