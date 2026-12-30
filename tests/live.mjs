// Reading, adding, moving and deleting on the real tweek.so. Run it by hand, with
// live-details.mjs, after Tweek changes its page. Same variables as e2e.mjs.
import assert from 'node:assert/strict';
import { context, day, frame, from, page, ready, shot, shows, start, step, task, today, tweek } from './live-setup.mjs';

await step('read the month', async () => {
  await ready();
  for (const [date, list] of Object.entries(start)) {
    if (await day(date).count()) assert.equal(await day(date).locator('.task').count(), list.length);
  }
  await shot('month');
});
await step('the mouse reaches the view everywhere but on the toolbar', async () => {
  await frame.evaluate(() => { window.at = ''; addEventListener('mousemove', (e) => { window.at = `${e.clientX} ${e.clientY}`; }, true); });
  const missed = [];
  for (let y = 10; y < 900; y += 53) for (let x = 10; x < 1440; x += 85) {
    if (x > 1200 && y < 90) continue;
    await page.mouse.move(x, y);
    if (await frame.evaluate(() => window.at) !== `${x} ${y}`) missed.push(`${x},${y}`);
  }
  assert.deepEqual(missed, []);
  for (const view of ['Year', 'Month']) {
    await frame.locator('.tabs button', { hasText: view }).click();
    assert.equal(await frame.locator('.tabs [aria-current]').textContent(), view);
    await ready();
  }
});
await step('add two in a row', async () => {
  await day(from).hover();
  await day(from).locator('.add').click();
  await page.keyboard.type('Added one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Added two', { delay: 60 });
  await page.keyboard.press('Enter');
  await shows((w) => w[from].includes('Added one') && w[from].includes('Added two'));
  await page.keyboard.press('Escape');
});
await step('complete', async () => {
  if (await day(from).locator('.more').count()) await day(from).locator('.more').first().click();
  const row = task(from, 'Added one');
  await row.hover();
  await row.locator('input').click();
  await shows((w) => w[from].includes('Added one*'));
});
await step('rename', async () => {
  await task(from, 'Added two').locator('button').click();
  await frame.locator('#editor [name=text]').fill('Renamed two');
  await frame.locator('#editor [value=save]').click();
  await shows((w) => w[from].includes('Renamed two'));
});
await step('reorder in Tweek itself', async () => {
  await task(from, 'Renamed two').locator('button').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await shows((w) => w[from].indexOf('Renamed two') === w[from].length - 2);
  await page.waitForTimeout(100);
  await task(from, 'Renamed two').dragTo(task(from, 'Mark me complete'), { targetPosition: { x: 40, y: 3 } });
  await shows((w) => w[from][0] === 'Renamed two');
});
await step('move to another day, at a chosen place', async () => {
  await task(from, 'Renamed two').dragTo(day(today).locator('.task').first(), { targetPosition: { x: 40, y: 3 } });
  await shows((w) => w[today][0] === 'Renamed two' && !w[from].includes('Renamed two'));
});
await step('Tweek keeps its own order: the move stands, nothing is refused', async () => {
  // Without arrow keys, the drag ends where it began, as when Tweek sorts the day itself.
  await page.evaluate(() => {
    window.block = (e) => { if (e.key.startsWith('Arrow')) e.stopImmediatePropagation(); };
    window.addEventListener('keydown', window.block, true);
  });
  await task(today, 'Renamed two').dragTo(day(from).locator('.task').last(), { targetPosition: { x: 40, y: 3 } });
  await shows((w) => w[from].includes('Renamed two'));
  await page.waitForTimeout(300);
  const names = () => day(from).locator('.task .label').allTextContents();
  // The view shows it where it was dropped, then where Tweek put it: first.
  for (let i = 0; i < 60 && (await names())[0] !== 'Renamed two'; i++) await page.waitForTimeout(50);
  assert.deepEqual(await names(), (await tweek())[from].map((t) => t.replace('*', '')));
  assert.equal(await frame.locator('#toast').isVisible(), false);
  await page.evaluate(() => window.removeEventListener('keydown', window.block, true));
  await task(from, 'Renamed two').dragTo(day(today).locator('.task').first(), { targetPosition: { x: 40, y: 3 } });
  await shows((w) => w[today][0] === 'Renamed two');
});
await step('move two months ahead by date, and back', async () => {
  const [y, m] = today.split('-').map(Number);
  const later = new Date(Date.UTC(y, m + 1, 9)).toISOString().slice(0, 10);
  await task(today, 'Renamed two').locator('button').click();
  await frame.locator('#editor [name=date]').fill(later);
  await frame.locator('#editor [value=save]').click();
  await shows((w) => !w[today].includes('Renamed two'));
  await frame.locator('#title').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await task(later, 'Renamed two').waitFor({ timeout: 15_000 });
  await task(later, 'Renamed two').locator('button').click();
  await frame.locator('#editor [name=date]').fill(today);
  await frame.locator('#editor [value=save]').click();
  await shows((w) => w[today].includes('Renamed two'));
  await page.keyboard.press('t');
  await task(today, 'Renamed two').waitFor({ timeout: 15_000 });
});
await step('delete', async () => {
  await task(today, 'Renamed two').locator('button').click();
  await frame.locator('#delete').click();
  await frame.locator('#delete').click();
  await shows((w) => !w[today].includes('Renamed two'));
});
await step('nothing left open in Tweek', async () => {
  assert.equal(await page.evaluate(() => document.querySelectorAll('[role=dialog]').length), 0);
});
await step("follows Tweek's dark mode", async () => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(1200);
  assert.equal(await frame.evaluate(() => getComputedStyle(document.body, '::before').backgroundColor), 'rgb(0, 0, 0)');
  await page.emulateMedia({ colorScheme: 'light' });
});
await step('no edit was refused', async () => assert.equal(await frame.locator('#toast').textContent(), ''));
await step('read a year', async () => {
  await frame.locator('.tabs [data-action=year]').click();
  await ready();
  await shot('year');
  await shows(() => true);
});
// Last: after a screenshot with emulated colors, headless Chrome misses clicks.
await page.emulateMedia({ colorScheme: 'dark' });
await page.waitForTimeout(1200);
await shot('dark');
await context.close();
