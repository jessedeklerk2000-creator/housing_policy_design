// The competitor's On/Off switch (30 Nov 2026): off by default; On joins it to the circuit at rest (blocks open with +, its
// statements exist), Off takes it out again.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
const sw = page.getByRole('group', { name: 'Competitor in the market' });
const res = { offAtStart: await page.locator('.bus-comp.off').count() };
await sw.getByRole('button', { name: 'On' }).click(); await page.waitForTimeout(9000);
res.on = { off: await page.locator('.bus-comp.off').count(), expand: await page.getByRole('button', { name: 'Expand Competitor bank' }).count() };
await page.getByRole('button', { name: 'Expand Competitor bank' }).click(); await page.waitForTimeout(1200);
res.onBlocks = await page.getByRole('button', { name: 'Expand Banking Operations' }).count();
await page.locator('.bus-canvas').screenshot({ path: `${out}/comp_switch_on.png` });
await sw.getByRole('button', { name: 'Off' }).click(); await page.waitForTimeout(9000);
res.offAgain = await page.locator('.bus-comp.off').count();
if (res.offAtStart !== 1 || res.on.off !== 0 || !res.on.expand || res.onBlocks < 1 || res.offAgain !== 1) fail.push(res);
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
