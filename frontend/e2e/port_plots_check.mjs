// portfolio box (4 Dec 2026): y-axis on the vintages; every row plots over time when clicked
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
for (const n of ['My Bank', 'Treasury', 'Mortgage portfolio']) { await page.getByRole('button', { name: `Expand ${n}` }).first().dispatchEvent('click'); await page.waitForTimeout(1500); }
await page.getByLabel('Rate shock (SOT)').selectOption('parallel_down'); await page.waitForTimeout(1500);
await page.waitForFunction(() => !document.querySelector('[aria-label="Running"]'), null, { timeout: 120000 }); await page.waitForTimeout(2500);
const box = page.locator('.port-body').first();
const rows = await box.locator('.port-row').count();

for (const t of ['Prepaid, a year (total)', 'Economic value (worth today)', 'Moving rate']) await box.locator('.port-row', { hasText: t }).first().click();
await page.waitForTimeout(800);
const plots = await box.locator('.port-card').count(), ticks = await box.locator('svg').first().locator('text.mini-tick').count();
const head = box.locator('.port-card .stmt-plot-head').first(), hb = await head.boundingBox();
await page.mouse.move(hb.x + 40, hb.y + 8); await page.mouse.down(); await page.mouse.move(hb.x + 240, hb.y + 160, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(400);
const hb2 = await head.boundingBox(); const moved = Math.round(hb2.x - hb.x) + ',' + Math.round(hb2.y - hb.y);
await page.locator('.bus-canvas').screenshot({ path: 'e2e/shots/port_plots.png' }); await box.locator('.port-card').nth(1).screenshot({ path: 'e2e/shots/port_card.png' }); await box.locator('svg').first().evaluate(el => { el.scrollIntoView(); el.style.background = '#fff'; }); await box.locator('svg').first().screenshot({ path: 'e2e/shots/port_vintages.png' });
if (rows < 11 || plots !== 3) fail.push({ rows, plots });
if (moved === '0,0') fail.push('drag did not move');
console.log(JSON.stringify({ fail, rows, plots, ticks, moved, errors })); await browser.close();
