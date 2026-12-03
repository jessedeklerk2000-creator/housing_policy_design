// The competitor as My Bank (27 Nov 2026): story step 2 offers the rate-step analyses; the run goes onto the canvas; the
// competitor opens into Banking Operations (breadboard), Treasury, Accounting (statements that grow), ALCO, Σ and ALM Desk
// (breadboard); plotting a statement line opens its plot card inside the box. No Ports/Combined or Government/Bank switch.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 60000 }); await page.waitForTimeout(1500);
const res = { switches: await page.getByRole('group', { name: 'Connections' }).count() + await page.getByRole('group', { name: 'Who controls' }).count() };
await page.getByRole('button', { name: 'Guided tour' }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: /^Step 6:/ }).click(); await page.waitForTimeout(800); await page.getByRole('button', { name: 'Leave the tour' }).click();  /* tour step 4: the competitor in the circuit */ await page.waitForTimeout(6000);
res.stepBox = await page.locator('.story-caption').count();  // no caption box
const click = async (name, i = -1) => { const b = page.getByRole('button', { name }); const n = await b.count(); if (!n) { fail.push('no ' + name); return; } await (i < 0 ? b.last() : b.nth(i)).click(); await page.waitForTimeout(900); };
await click('Expand Banking Operations'); if (!(await page.locator('svg[aria-label="Competitor ALM Desk breadboard"]').count())) await click('Expand ALM Desk');  /* tour step 6 opens its desk (3 Dec 2026) */ /* step 2 opens its statements */
res.compBoards = await page.locator('svg[aria-label="Competitor ALM Desk breadboard"]').count() + await page.locator('svg[aria-label="Competitor Operations breadboard"]').count();
// plot a line of the competitor's income statement: the plot card must sit inside its (grown) box
const body = page.locator('.bus-stmt-body').last(); const v = body.locator('.stmt-val').first(); await v.click({ force: true }); await page.waitForTimeout(1200);
const card = await body.locator('.stmt-plot-card').first().boundingBox(), box = await body.boundingBox();
res.plot = card && box ? { inside: card.y >= box.y - 2 && card.y + card.height <= box.y + box.height + 2, card: [Math.round(card.y), Math.round(card.height)], box: [Math.round(box.y), Math.round(box.height)] } : null;
if (res.switches || res.stepBox || res.compBoards !== 2 || !res.plot?.inside) fail.push(res);
await page.locator('.bus-canvas').screenshot({ path: `${out}/comp_blocks.png` });
await page.locator('svg[aria-label="Competitor ALM Desk breadboard"]').screenshot({ path: `${out}/comp_desk_board.png` }).catch(() => {});
await page.locator('svg[aria-label="Competitor Operations breadboard"]').screenshot({ path: `${out}/comp_ops_board.png` }).catch(() => {});
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
