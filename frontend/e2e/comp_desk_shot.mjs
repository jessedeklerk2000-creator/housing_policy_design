// the competitor's desk breadboard alone, full size (2 Dec 2026: two loops, no floor)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: /^Step 6:/ }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: 'Leave the tour' }).click(); await page.waitForTimeout(6000);
await page.getByRole('button', { name: 'Expand ALM Desk' }).last().click(); await page.waitForTimeout(1200);
const svg = page.locator('svg[aria-label="Competitor ALM Desk breadboard"]');
await svg.evaluate(el => { el.style.position = 'fixed'; el.style.left = '0'; el.style.top = '0'; el.style.width = '1300px'; el.style.height = '1240px'; el.style.zIndex = '99999'; el.style.background = '#fff'; });
await page.setViewportSize({ width: 1300, height: 1240 });
await page.screenshot({ path: 'e2e/shots/comp_desk_full.png', clip: { x: 0, y: 0, width: 1300, height: 1240 } });
console.log(JSON.stringify({ errors, text: (await svg.textContent()).slice(0, 600) })); await browser.close();
