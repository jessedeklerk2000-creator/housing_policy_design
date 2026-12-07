// The CEO's choices in the side panel (30 Nov 2026): the competitor in the circuit, its CEO raises its mortgage rate by
// 0.5 pp; the side panel opens by itself with the response plots (run with the choices minus without).
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('group', { name: 'Competitor in the market' }).getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(8000);
await page.getByRole('button', { name: 'Expand Competitor bank' }).click(); await page.waitForTimeout(1200);
await page.getByRole('button', { name: 'Expand Treasury' }).last().click(); await page.waitForTimeout(1000); await page.getByRole('button', { name: 'Expand ALCO' }).last().click();  /* ALCO (4 Dec 2026) */ await page.waitForTimeout(800);
const res = { before: await page.locator('.ceo-effect').count() };
for (let i = 0; i < 2; i++) { await page.locator('.ceo-panel').last().getByRole('button', { name: 'Mortgage rate higher' }).click(); await page.waitForTimeout(300); }
await page.getByRole('button', { name: 'Build', exact: true }).first().click();  // CEO choices are staged until Build (2 Dec 2026)
await page.waitForSelector('.ceo-effect .lab-card', { timeout: 90000 }).catch(() => {});
res.after = await page.locator('.ceo-effect').count();
res.cards = await page.locator('.ceo-effect .lab-card').count();
res.story = (await page.locator('.ceo-effect .lab-story').innerText().catch(() => '')).slice(0, 400);
await page.screenshot({ path: `${out}/ceo_effect.png` });
if (res.before !== 0 || res.after !== 1 || res.cards < 10 || !res.story.includes('competitor')) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
