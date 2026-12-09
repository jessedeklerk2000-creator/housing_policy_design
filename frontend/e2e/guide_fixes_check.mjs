// Guided tour fixes (9 Dec 2026): step 7 crisis card shows the W and no 'press ▶' text; step 8 pins only the crisis and
// the price; the Tax Authority's controller opens into the full PID breadboard.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? '.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } }); const errors = [], fail = [], res = {}; page.on('pageerror', e => errors.push(String(e)));
const showAll = async (max = 12) => { for (let i = 0; i < max; i++) { const b = page.locator('.coach button', { hasText: 'Show me' }); const c = page.locator('.coach button', { hasText: 'Continue' });
  if (await b.count()) await b.first().click(); else if (await c.count()) await c.first().click(); else break; await page.waitForTimeout(2500); } };
// step 7: its sub-steps until the crisis card is pinned
await page.goto('http://127.0.0.1:8001/?tour=7'); await page.waitForSelector('.coach', { timeout: 90000 }); await page.waitForTimeout(2500);
for (let i = 0; i < 9; i++) { const b = page.locator('.coach button', { hasText: 'Show me' }), c = page.locator('.coach button', { hasText: 'Continue' });
  if (await page.locator('.pin-card[data-pin="d_crisis:s"]').count()) break;
  if (await b.count()) await b.first().click(); else if (await c.count()) await c.first().click(); await page.waitForTimeout(3000); }
await page.waitForTimeout(4000);
res.waitingText = await page.locator('.waiting').count();
const crisis = page.locator('.pin-card[data-pin="d_crisis:s"]'); res.crisisCard = await crisis.count();
if (res.crisisCard) await crisis.screenshot({ path: `${out}/step7_crisis.png` });
if (res.waitingText) fail.push('a "press ▶" message is still shown');
// step 8: only the crisis shock and the price
await page.goto('http://127.0.0.1:8001/?tour=8'); await page.waitForSelector('.coach', { timeout: 90000 }); await page.waitForTimeout(3000);
res.step8pins = await page.locator('.pin-card').evaluateAll(els => els.map(e => e.getAttribute('data-pin')));
if (res.step8pins.some(p => p && p.startsWith('d_mortgages'))) fail.push('step 8 still pins mortgage lending');
// the full breadboard: step 9 opens the Tax Authority's rule
await page.goto('http://127.0.0.1:8001/?tour=9'); await page.waitForSelector('.coach', { timeout: 90000 }); await page.waitForTimeout(3000);
for (let i = 0; i < 8 && !(await page.locator('.part-zoom').count()); i++) { const b = page.locator('.coach button', { hasText: 'Show me' }), c = page.locator('.coach button', { hasText: /Continue|Skip/ });
  if (await b.count()) await b.first().click(); else if (await c.count()) await c.first().click(); await page.waitForTimeout(4000); }
const full = page.getByRole('button', { name: 'Open the full breadboard' });
res.fullButton = await full.count();
if (res.fullButton) { await full.first().dispatchEvent('click'); await page.waitForTimeout(1500); res.fullBoard = await page.locator('svg[aria-label="Full PID breadboard"]').count();
  if (res.fullBoard) await page.locator('svg[aria-label="Full PID breadboard"]').first().screenshot({ path: `${out}/full_pid.png` }); }
if (!res.fullBoard) fail.push('no full breadboard');
console.log(JSON.stringify({ fail, errors, res })); await browser.close();
