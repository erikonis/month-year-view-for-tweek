// Opens Month on the real tweek.so, logged out: every change is made to its built-in
// demo tasks, which exist only in this throwaway browser. Used by live*.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { midMonth } from './mid-month.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const root = path.resolve(import.meta.dirname, '..', process.env.DIST ?? ''); // DIST=dist/chrome tests the package
export const context = await chromium.launchPersistentContext(await mkdtemp(path.join(tmpdir(), 'myv-')), {
  executablePath: process.env.CHROMIUM, headless: true, channel: process.env.CHROMIUM ? undefined : 'chromium',
  viewport: null,
  // A real 1440x900 window: in an emulated one, Chrome misses clicks on frames near the bottom.
  args: ['--window-size=1440,987', `--disable-extensions-except=${root}`, `--load-extension=${root}`],
});
context.setDefaultTimeout(6000);
await midMonth(context);
export const page = await context.newPage();
page.on('pageerror', (e) => { console.log(`script error: ${e.stack}`); process.exitCode = 1; });
export const shot = (name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `live-${name}.png`) });
await page.goto('https://tweek.so/');
await page.waitForSelector('[data-rfd-draggable-id]');
await page.waitForTimeout(1500);
// The welcome card and cookie bar would cover the page.
await page.evaluate(() => { for (const e of document.querySelectorAll('body *')) if (getComputedStyle(e).position === 'fixed') e.style.display = 'none'; });

export const tweek = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-rfd-droppable-id^="todos:2"]')]
  .map((d) => [d.dataset.rfdDroppableId.slice(6), [...d.querySelectorAll('[data-rfd-draggable-id]')]
    .map((r) => r.querySelector('[role=checkbox]').ariaLabel + (r.querySelector('[aria-checked=true]') ? '*' : ''))])));
export const start = await tweek();
// Which days the demo tasks are on depends on the weekday.
export const from = Object.keys(start).find((d) => start[d].includes('Mark me complete'));
export const today = Object.keys(start).find((d) => d !== from && d.slice(0, 7) === from.slice(0, 7) && start[d].length);
await page.mouse.click(701, 858);
await page.waitForTimeout(800);
export const frame = page.frames()[1];
export const ready = async () => {
  await page.waitForTimeout(100);
  await frame.locator('#view[aria-busy=false]').waitFor({ timeout: 25_000 });
};
export const day = (date) => frame.locator(`.day[data-date="${date}"]`);
export const task = (date, text) => day(date).locator('.task:not(.pending)', { hasText: text });
export const shows = async (check) => {
  let last;
  for (let i = 0; i < 60; i++) {
    last = await tweek();
    if (Object.keys(last)[0] === Object.keys(start)[0] && check(last)) return;
    await page.waitForTimeout(50);
  }
  assert.fail(JSON.stringify(last));
};
export async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t0} ms)`); } catch (e) { console.log(`FAIL ${name}\n${e.message}\nview: ${await frame.locator('.tabs [aria-current]').textContent()} status: ${await frame.locator('#status').textContent()} toast: ${await frame.locator('#toast').textContent()}`); process.exitCode = 1; await shot(`fail-${name.replace(/\W+/g, '-')}`); if (process.env.BAIL) process.exit(1); }
}
