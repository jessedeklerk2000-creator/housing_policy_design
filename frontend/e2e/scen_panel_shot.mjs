// The compact scenario panel (7 Dec 2026): off, historical, steps
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Open scenario panel' }).click(); await page.waitForTimeout(600);
const panel = page.locator('.bank-scen');
await page.locator('.scen-compact .scen-row', { hasText: 'Shocks' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(600);  // shocks start off (9 Dec 2026)
await panel.screenshot({ path: `${out}/scen_hist.png` });
await page.getByRole('combobox', { name: 'Subsidy' }).selectOption('step'); await page.waitForTimeout(600);
await panel.screenshot({ path: `${out}/scen_steps.png` });
await page.locator('.scen-compact .segmented button', { hasText: 'Off' }).first().click(); await page.waitForTimeout(600);
await panel.screenshot({ path: `${out}/scen_off.png` });
console.log(JSON.stringify({ errors, w: (await panel.boundingBox()).width })); await browser.close();
