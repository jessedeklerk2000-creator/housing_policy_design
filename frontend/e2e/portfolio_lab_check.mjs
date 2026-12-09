// Portfolio lab (30 Nov 2026): rate move, vintages, EV curve against a further move, negative convexity; tour step 8.
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'e2e/shots';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1700, height: 1100 } }); const errors = [], fail = []; page.on('pageerror', e => errors.push(String(e)));
await page.goto('http://127.0.0.1:8001/?mode=bank&welcome=0'); await page.waitForSelector('.bus-diagram', { timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Open panel' }).click(); await page.waitForTimeout(400);  // the labs are in the panel (9 Dec 2026)
await page.getByRole('button', { name: 'Portfolio lab' }).click(); await page.waitForSelector('.rate-lab'); await page.waitForTimeout(9000);
const res = { cards: await page.locator('.lab-card').count(), story: await page.locator('.lab-story').first().innerText(), bars: await page.locator('.lab-card svg rect').count() };
const cvx = Number((res.story.match(/convexity (−?[\d.]+)/) ?? [])[1]?.replace('−', '-'));
res.cvx = cvx;
if (res.cards < 9 || !(cvx < 0) || res.bars < 10) fail.push(['down', res]);
await page.screenshot({ path: `${out}/portfolio_lab.png` });
// coupled valuation (1 Dec 2026): second story line, table and the coupled charts; coupled convexity above the snapshot's
// the lab opens in open loop since 4 Dec 2026; this comparison is about the closed loop (the desk pulls the rate back)
await page.getByRole('group', { name: 'My ALM desk' }).getByRole('button', { name: /closed/i }).click(); await page.waitForTimeout(2000); await page.waitForFunction(() => !document.querySelector('[aria-label="Valuing"]') && !/Valuing/.test(document.body.innerText), null, { timeout: 120000 }); await page.waitForTimeout(1500);
await page.waitForSelector('.lab-table', { timeout: 60000 });
res.coupled = await page.locator('.lab-story').nth(1).innerText();
const m = res.coupled.match(/convexity (−?[\d.]+) years² coupled against (−?[\d.]+)/);
res.cpl = m ? [Number(m[1].replace('−', '-')), Number(m[2].replace('−', '-'))] : null;
if (!res.cpl || !(res.cpl[0] > res.cpl[1])) fail.push(['coupled', res.coupled]);
res.cardsAll = await page.locator('.lab-card').count();
if (res.cardsAll < 15) fail.push(['coupled cards', res.cardsAll]);
await page.locator('.lab-sub').scrollIntoViewIfNeeded(); await page.locator('.lab-results').evaluate(e => { e.scrollTop = e.scrollHeight; });
await page.waitForTimeout(800); await page.screenshot({ path: `${out}/portfolio_lab_coupled.png` });
await page.locator('.lab-presets button').nth(1).click(); await page.waitForTimeout(9000);
res.up = await page.locator('.lab-story').first().innerText();
const cvxUp = Number((res.up.match(/convexity (−?[\d.]+)/) ?? [])[1]?.replace('−', '-'));
if (!(cvxUp > 0)) fail.push(['up', res.up]);
await page.getByRole('button', { name: 'Close Portfolio lab' }).click();
res.portfolioBlock = await page.locator('.stmt-portfolio').count();
console.log(JSON.stringify({ fail, res, errors })); await browser.close(); process.exit(0);
