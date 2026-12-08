// ALM canvas, closed blocks, at 2x: the real economy and the buses to the bank (layout check, 7 Dec 2026)
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 }, deviceScaleFactor: 2 }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2500);
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(900);
const b = await page.locator('.bus-diagram').boundingBox();
await page.screenshot({ path: `${out}/alm_zoom_left.png`, clip: { x: b.x, y: b.y, width: b.width * 0.62, height: b.height } });
await page.getByRole('button', { name: 'Expand Housing Market' }).first().dispatchEvent('click'); await page.waitForTimeout(1200);
await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(900);
const b2 = await page.locator('.bus-diagram').boundingBox();
await page.screenshot({ path: `${out}/alm_zoom_hm.png`, clip: { x: b2.x, y: b2.y, width: b2.width * 0.62, height: b2.height } });
console.log(JSON.stringify({ errors })); await browser.close();
