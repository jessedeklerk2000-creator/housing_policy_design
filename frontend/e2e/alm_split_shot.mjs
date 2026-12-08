// ALM canvas after the 7 Dec 2026 split: households and firms on their own, the Housing Market with housing investors and
// constructors, the central bank outside the Financial sector, 'Loans' bus, u-names clear of the portfolio arrow
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(2500);
const fit = async () => { await page.locator('.react-flow__controls-fitview').click(); await page.waitForTimeout(900); };
const exp = async n => { await page.getByRole('button', { name: `Expand ${n}` }).first().dispatchEvent('click'); await page.waitForTimeout(1200); };
const labels = await page.locator('.bus-diagram').evaluate(el => [...el.querySelectorAll('text, .bus-block-title, b, span')].map(t => t.textContent).filter(t => /Loans|Central bank|Households|Firms|Housing|firm/i.test(t ?? '')).slice(0, 40));
await fit(); await page.screenshot({ path: `${out}/alm_split_closed.png` });
await exp('Housing Market'); await exp('Financial sector'); await exp('Central bank'); await fit(); await page.screenshot({ path: `${out}/alm_split_open.png` });
await exp('My Bank'); await exp('Banking Operations'); await exp('Treasury'); await fit(); await page.screenshot({ path: `${out}/alm_split_bank.png` });
// zoom on the gap between Operations and Treasury
const box = await page.locator('.bus-diagram').boundingBox();
console.log(JSON.stringify({ labels, errors, box })); await browser.close();
