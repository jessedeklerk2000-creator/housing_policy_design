// 11 Dec 2026: both banks' desk breadboards (My Bank NII desk, competitor Tier 1 & NSFR desk), high resolution.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1050 }, deviceScaleFactor: 2 }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0');
await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(2000);
const exp = async re => { const l = await page.locator('button[aria-label^="Expand"]').evaluateAll(b => b.map(x => x.getAttribute('aria-label'))); const h = l.filter(x => re.test(x)); for (const x of h) { await page.getByRole('button', { name: x, exact: true }).first().dispatchEvent('click'); await page.waitForTimeout(600); } return l; };
await exp(/My Bank/); await exp(/Treasury/); await exp(/ALCO/);
await page.getByRole('button', { name: 'Net interest income', exact: true }).first().dispatchEvent('click'); await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Build' }).first().dispatchEvent('click'); await page.waitForTimeout(7000);
await page.locator('button[aria-label^="Collapse ALCO"]').first().dispatchEvent('click'); await page.waitForTimeout(500);
await exp(/ALM Desk/); await page.waitForTimeout(1500);
await page.locator('.bus-breadboard svg').first().screenshot({ path: out + '/me_nii.png' });
console.log(JSON.stringify({ errors, n: await page.locator('.bus-breadboard svg').count() }));
await browser.close();
