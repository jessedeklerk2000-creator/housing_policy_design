// Screenshot: My Bank -> Treasury open (desk and Operations closed): the u lines and the risk-free tap
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots', open = (process.argv[3] ?? 'My Bank,Treasury').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1900, height: 1150 } }); const errors = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
for (const n of open) { await page.getByRole('button', { name: `Expand ${n}` }).first().click(); await page.waitForTimeout(1500); }
await page.waitForTimeout(3000); await page.locator(".port-panel").count() && await page.getByRole("button", { name: "Collapse panel" }).click().catch(() => {}); await page.waitForTimeout(800); await page.locator(".react-flow__controls-fitview").click(); await page.waitForTimeout(900); await page.screenshot({ path: `${out}/u_lines_${open.length}.png` });
console.log(JSON.stringify({ errors })); await browser.close();
