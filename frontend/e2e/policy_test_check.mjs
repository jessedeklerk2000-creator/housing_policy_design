// Policy test (10 Dec 2026): "Test a policy" opens the left panel with the three questions; a square runs the test and
// the baseline at once, the cards show both, the table shows the differences; a world click runs again.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true }); const p = await b.newPage({ viewport: { width: 1600, height: 900 } }); const errors = []; p.on('pageerror', e => errors.push(String(e)));
await p.goto('http://127.0.0.1:8001/?welcome=0'); await p.waitForSelector('.react-flow', { timeout: 90000 }); await p.waitForTimeout(1500);
const idle = () => p.waitForFunction(() => !document.querySelector('[aria-label="Running"]') && !document.querySelector('.ptest button:disabled'), null, { timeout: 60000 });
await p.getByRole('button', { name: 'Test a policy yourself' }).click(); await idle(); await p.waitForTimeout(2000);
const panel = await p.locator('.ptest').count(), cards1 = await p.locator('.pin-card').count();
const table1 = await p.locator('.ptest-out tbody tr').allInnerTexts();
await p.screenshot({ path: process.argv[2] + '/ptest_1.png' });
await p.getByRole('radiogroup', { name: 'Subsidy for home owners' }).getByRole('radio', { name: '▼ Down' }).click(); await idle(); await p.getByRole('radiogroup', { name: 'Subsidy for renters' }).getByRole('radio', { name: '▲ Up' }).click(); await idle(); await p.waitForTimeout(800);   // owners down, renters up
await p.locator('.ptest-worlds button', { hasText: 'Financial crisis' }).click(); await idle(); await p.waitForTimeout(1500);
const table2 = await p.locator('.ptest-out tbody tr').allInnerTexts();
await p.screenshot({ path: process.argv[2] + '/ptest_2.png' });
const fail = []; if (errors.length) fail.push('page errors'); if (!panel) fail.push('no panel'); if (cards1 < 5) fail.push('cards ' + cards1); if (table1.length !== 4) fail.push('no table'); if (JSON.stringify(table1) === JSON.stringify(table2)) fail.push('table did not change');
console.log(JSON.stringify({ fail, errors, cards1, table1, table2 })); await b.close();
