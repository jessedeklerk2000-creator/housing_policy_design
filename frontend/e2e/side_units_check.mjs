// both ends of a bank line show the same number in bank units (2 Dec 2026)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1250 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('group', { name: 'Competitor in the market' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(8000);
const vals = await page.$$eval('.bus-diagram g', gs => gs.filter(g => g.querySelector(':scope > text.bus-meter')?.textContent === 'f').map(g => { const c = g.querySelector('circle'); return [c.getAttribute('stroke'), Math.round(+c.getAttribute('cx')), Math.round(+c.getAttribute('cy')), [...g.querySelectorAll(':scope > title')].map(t => t.textContent)[1]]; }));
await page.locator('.bus-wires g, .bus-over g').filter({ has: page.locator('title', { hasText: 'Mortgages (€): click to plot its flows' }) }).first().dispatchEvent('click'); await page.waitForTimeout(800);
const rows = await page.locator('.bus-pick').first().locator('.bus-pick-row').allInnerTexts();
console.log(JSON.stringify({ vals, rows: rows.slice(0, 8), errors })); await browser.close();
