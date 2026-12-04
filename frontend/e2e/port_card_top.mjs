import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } });
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
for (const n of ['My Bank', 'Treasury', 'Mortgage portfolio']) { await page.getByRole('button', { name: `Expand ${n}` }).first().dispatchEvent('click'); await page.waitForTimeout(1500); }
const box = page.locator('.port-body').first();
await box.locator('.port-row', { hasText: 'Book (balance owed)' }).first().click(); await page.waitForTimeout(800);
await page.getByRole('button', { name: 'fit view' }).click().catch(() => {}); await page.waitForTimeout(800);
const info = await page.evaluate(() => { const c = document.querySelector('.port-card'); const r = c.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  const cs = getComputedStyle(c); return { rect: [r.x, r.y, r.width, r.height].map(Math.round), top: top ? top.className + ' | ' + (top.closest('.map-node')?.className ?? '') : null, vis: cs.visibility, disp: cs.display, op: cs.opacity }; });
await page.screenshot({ path: 'e2e/shots/port_card_full.png' });
console.log(JSON.stringify(info)); await browser.close();
