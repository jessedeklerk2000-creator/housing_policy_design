// 11 Dec 2026: the competitor's desk breadboard (Tier 1 & NSFR, then NII), high resolution.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1050 }, deviceScaleFactor: 2 }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0');
await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(2000);
const list = () => page.locator('button[aria-label^="Expand"]').evaluateAll(b => b.map(x => x.getAttribute('aria-label')));
const exp = async re => { for (const x of (await list()).filter(x => re.test(x))) { await page.getByRole('button', { name: x, exact: true }).first().dispatchEvent('click'); await page.waitForTimeout(700); } };
await page.locator('.comp-switch button', { hasText: 'On' }).first().dispatchEvent('click'); await page.waitForTimeout(8000);
await exp(/Competitor/); const l1 = await list(); await exp(/Treasury/); const l2 = await list();
await exp(/ALM Desk/); await page.waitForTimeout(1500);
const n = await page.locator('.bus-breadboard svg').count();
const snap = async name => { await page.evaluate(() => { document.getElementById('snap')?.remove(); const svgs = document.querySelectorAll('.bus-breadboard svg'); const c = svgs[svgs.length - 1].cloneNode(true);
  const d = document.createElement('div'); d.id = 'snap'; d.style.cssText = 'position:fixed;left:0;top:0;width:1600px;z-index:99999;background:#fff'; c.setAttribute('width', '1600'); c.removeAttribute('height'); d.appendChild(c); document.body.appendChild(d); });
  await page.waitForTimeout(300); await page.locator('#snap').screenshot({ path: out + '/' + name + '.png' }); };
if (n) await snap('comp_t1');
// its NII desk: the competitor's ALCO box -> Net interest income -> Build
await exp(/ALCO/); const nb = page.getByRole('button', { name: 'Net interest income', exact: true }); if (await nb.count()) { await nb.last().dispatchEvent('click'); await page.waitForTimeout(300); await page.getByRole('button', { name: 'Build' }).last().dispatchEvent('click'); await page.waitForTimeout(8000); await snap('comp_nii'); }
console.log(JSON.stringify({ errors, n, l1, l2 }));
await browser.close();
