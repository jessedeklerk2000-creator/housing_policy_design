// a series at rest draws flat (3 Dec 2026): My Bank's mortgage flow card in the calm tour step 1
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(6000);
await page.getByRole('button', { name: 'Leave the tour' }).click(); await page.waitForTimeout(500);
const g = page.locator('.bus-over g').filter({ has: page.locator('title', { hasText: 'Flow f at the cursor' }) });
const n = await g.count(); let got = null;
for (let i = 0; i < n && !got; i++) { await g.nth(i).dispatchEvent('click'); await page.waitForTimeout(300);
  const t = await page.locator('.bus-pick').last().innerText().catch(() => ''); if (t.startsWith('My Bank: Mortgages')) got = page.locator('.bus-pick').last(); else await page.locator('.bus-pick').last().getByRole('button').first().click().catch(() => {}); }
if (got) await got.screenshot({ path: 'e2e/shots/flat_card.png' });
console.log(JSON.stringify({ found: !!got, text: got ? (await got.innerText()).slice(0, 200) : '', errors })); await browser.close();
