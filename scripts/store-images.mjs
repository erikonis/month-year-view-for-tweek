// Makes the store pictures on the logged-out demo of tweek.so,
// with invented tasks. Same variables as tests/e2e.mjs.
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { midMonth } from '../tests/mid-month.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist/chrome');
const context = await chromium.launchPersistentContext(await mkdtemp(path.join(tmpdir(), 'myv-')), {
  executablePath: process.env.CHROMIUM, channel: process.env.CHROMIUM ? undefined : 'chromium', headless: true, viewport: null,
  args: ['--window-size=1280,887', `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
context.setDefaultTimeout(8000);
await midMonth(context, true);
const page = await context.newPage();
const shot = (name) => page.screenshot({ path: path.join(root, 'store', `${name}.png`) });
await page.goto('https://tweek.so/');
await page.waitForSelector('[data-rfd-draggable-id]');
await page.waitForTimeout(1500);
await page.evaluate(() => { for (const e of document.querySelectorAll('body *')) if (getComputedStyle(e).position === 'fixed') e.style.display = 'none'; });

// Fill four weeks before and three after with invented tasks.
const names = ['Gym', 'Team meeting', 'Call grandma', 'Water plants', 'Read 20 pages', 'Groceries', 'Dentist', 'Weekly report', 'Pay rent', 'Laundry', 'Train tickets', 'Coffee, Anna', 'Fix the bike', 'Plan the week', 'Clean kitchen', 'Language class', 'Send invoice', 'Birthday gift', 'Bake bread', 'Backup laptop'];
const days = page.locator('[data-rfd-droppable-id^="todos:2"]');
const go = async (label) => {
  await page.locator(`[class*="_toolbar_"] button[aria-label=${label}]`).click();
  await page.waitForTimeout(450);
};
const inTweek = {};
let n = 0;
for (let i = 0; i < 4; i++) await go('Previous');
for (let week = 0; week < 8; week++) {
  for (let d = 0; d < 7; d++) {
    const day = days.nth(d);
    const add = [2, 3, 1, 2, 3, 1, 0][(d + week) % 7];
    if (add) await day.locator('input[type=text]').last().click();
    for (let k = 0; k < add; k++) {
      await page.keyboard.type(names[(n++ * 7) % names.length]);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(40);
    }
  }
  if (week < 4) await days.locator('[role=checkbox]').evaluateAll((boxes) => boxes.forEach((box, i) => { if (i % 4) box.click(); }));
  await page.waitForTimeout(100);
  for (const [date, count] of await days.evaluateAll((all) => all.map((day) => [day.dataset.rfdDroppableId.slice(6), day.querySelectorAll('[data-rfd-draggable-id]').length]))) inTweek[date] = count;
  if (week < 7) await go('Next');
}
for (let i = 0; i < 3; i++) await go('Previous');
const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
const tab = (offset) => page.mouse.click(width / 2 + offset, height - 42);
await tab(-19);
await page.waitForTimeout(700);
const frame = page.frames()[1];
const ready = async () => { await page.waitForTimeout(300); await frame.locator('#view[aria-busy=false]').waitFor(); await page.waitForTimeout(500); };
await ready();
await page.mouse.move(5, 400);
await shot('1-month');
// Every task must have been read.
const month = Object.entries(inTweek).filter(([date]) => date.slice(0, 7) === new Date().toISOString().slice(0, 7));
const read = await frame.evaluate(async () => Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('tasks:')).flatMap(([, v]) => v.tasks.map((t) => t.date)));
const wrong = month.filter(([date, count]) => read.filter((d) => d === date).length !== count);
console.log(`${month.length} days compared, ${month.reduce((n, [, c]) => n + c, 0)} tasks, wrong: ${JSON.stringify(wrong)}`);
if (wrong.length) process.exitCode = 1;
await frame.locator('.tabs [data-action=year]').click();
await ready();
await frame.locator('.mini.now .mini-grid button:is(.l2, .l3)').first().hover();
await page.waitForTimeout(300);
await shot('2-year');
await frame.locator('.tabs [data-action=month]').click();
await ready();
const task = frame.locator('.task:not(.done)', { hasText: 'Tap and edit' }).locator('button');
await task.click();
await frame.locator('#note[contenteditable=true]:not([aria-busy=true])').click();
await page.keyboard.type('Bring the ');
await page.keyboard.press('Control+b');
await page.keyboard.type('blue folder');
await frame.locator('#colors [data-color]:not([data-color=""])').first().click();
await page.waitForTimeout(500);
await shot('3-task');
await page.keyboard.press('Escape');
await frame.locator('#editor').waitFor({ state: 'hidden' });
await task.click({ button: 'right' });
await page.waitForTimeout(500);
await shot('4-menu');
await page.keyboard.press('Escape');
await page.emulateMedia({ colorScheme: 'dark' });
await page.waitForTimeout(1200);
await page.mouse.move(5, 400);
await frame.evaluate(() => document.activeElement.blur());
await page.waitForTimeout(300);
await shot('5-dark');

const tile = await context.newPage();
const icon = (await readFile(path.join(root, 'store/icon-firefox.png'))).toString('base64');
const font = (await readFile(path.join(root, 'src/fonts/Inter-latin.woff2'))).toString('base64');
await tile.setViewportSize({ width: 440, height: 280 });
await tile.setContent(`<style>@font-face{font-family:Inter;src:url(data:font/woff2;base64,${font});font-weight:100 900}
  body{margin:0;height:280px;display:flex;align-items:center;gap:28px;padding:0 40px;box-sizing:border-box;background:#5167f4;color:#fff;font:700 36px/42px Inter;letter-spacing:-1px}
  img{width:112px;border-radius:26px;box-shadow:0 0 0 2px #ffffff66}</style><img src="data:image/png;base64,${icon}"><div>Month<br>&amp; Year<br>View</div>`);
await tile.evaluate(() => document.fonts.ready);
await tile.screenshot({ path: path.join(root, 'store/tile-440x280.png') });
await context.close();
