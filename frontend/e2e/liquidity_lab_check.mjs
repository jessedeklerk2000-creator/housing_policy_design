// Liquidity lab (4 Dec 2026): one month hour by hour, house bank on (blue) vs off (grey); the tax due date gives an intraday buffer
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 1300 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Open panel' }).click(); await page.waitForTimeout(400);  // the labs are in the panel (9 Dec 2026)
await page.getByRole('button', { name: 'Liquidity lab' }).click(); await page.waitForTimeout(800);
const dlg = page.getByRole('dialog', { name: 'Liquidity lab' }); const stats = await dlg.locator('.liq-stats').innerText();
await dlg.screenshot({ path: `${out}/liquidity_lab.png` });
for (const d of ['Allowances (20th)', 'Wages (24th)']) { await dlg.getByRole('button', { name: d }).click(); await page.waitForTimeout(300); await dlg.locator('.liq-chart').nth(1).screenshot({ path: `${out}/liquidity_${d.slice(0, 5)}.png` }); }
const charts = await dlg.locator('.liq-chart').count(); if (charts !== 3) fail.push({ charts });
console.log(JSON.stringify({ fail, stats, errors })); await browser.close();
