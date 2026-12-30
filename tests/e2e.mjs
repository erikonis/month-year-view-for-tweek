// Loads the extension in Chromium against a fake Tweek. No account needed.
// PLAYWRIGHT_CORE: path to playwright-core. CHROMIUM: browser binary (optional).
// SHOTS: folder for screenshots (optional).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const root = path.resolve(import.meta.dirname, '..', process.env.DIST ?? ''); // DIST=dist/chrome tests the package
const context = await chromium.launchPersistentContext(await mkdtemp(path.join(tmpdir(), 'myv-')), {
  executablePath: process.env.CHROMIUM, headless: true, channel: process.env.CHROMIUM ? undefined : 'chromium',
  viewport: null,
  // A real 1440x900 window: in an emulated one, Chrome misses clicks on frames near the bottom.
  args: ['--window-size=1440,987', `--disable-extensions-except=${root}`, `--load-extension=${root}`],
});
context.setDefaultTimeout(5000);

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const Y = now.getFullYear();
const M = `${Y}-${pad(now.getMonth() + 1)}`;
const texts = ['Call the dentist', 'Pay rent', 'Žolinės planai ir šventė', 'Review pull requests', 'Buy oat milk', 'Plan the Riga trip with everyone', '<img src=x onerror=alert(1)>', 'Water plants'];
let tasks = [];
for (let m = 1; m <= 12; m++) for (let d = 1; d <= 28; d++) {
  for (let i = 0; i < (d * 7 + m * 3) % 9; i++) {
    tasks.push({ id: `t${m}-${d}-${i}`, calendarId: 'c1', date: `${Y}-${pad(m)}-${pad(d)}`, text: texts[(d + i) % 8], done: (d + i) % 3 === 0, color: ['blank', 'yellowish', 'blank', 'pink', 'blank', 'lilac'][(d * i) % 6] });
  }
}
tasks = tasks.filter((t) => ![`${M}-10`, `${M}-11`, `${M}-12`].includes(t.date));
tasks.push({ id: 'known', calendarId: 'c1', date: `${M}-12`, text: 'Known task', done: false });
tasks.push({ id: 'move', calendarId: 'c1', date: `${M}-10`, text: 'Move me', done: false });
tasks.push({ id: 'r_1', calendarId: 'c1', date: `${M}-11`, text: 'Standup', done: false, virtual: true, recurringTodoId: 'r', isoDate: `${M}-11T09:30:00` });

// Tweek's week markup, in German. Like Tweek, it loads the calendar once at the
// start and then draws weeks from memory.
const FAKE_WEEK = `<!doctype html><html lang="de"><meta charset="utf-8"><title>Fake Tweek</title><body>
<div id="root"><div class="_toolbar_x_1" style="position:absolute;top:28px;right:24px"><button aria-label="Neu" onclick="window.account=1+(window.account||0)">Me</button><button aria-label="Zurück" onclick="go(-7)">‹</button><button aria-label="Weiter" onclick="go(7)">›</button></div><div id="week" style="margin-top:100px"></div></div>
<script>
const iso = (d) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
let monday = new Date(); monday.setHours(12); monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
window.steps = 0;
async function draw() {
  const start = iso(monday);
  week.innerHTML = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(d.getDate() + i);
    return '<div data-rfd-droppable-id="todos:' + iso(d) + '"></div>'; }).join('');
  if (!window.all) return;
  for (const t of all) {
    const day = document.querySelector('[data-rfd-droppable-id="todos:' + t.date + '"]');
    if (!day) continue;
    const row = document.createElement('div'); row.setAttribute('data-rfd-draggable-id', t.id);
    row.innerHTML = '<div role="button"><span class="_pill_x_9"><span class="_title_x_1"></span></span></div><button role="checkbox"></button>';
    row.querySelector('[class^=_title]').textContent = (t.isoDate ? t.isoDate.slice(11, 16) + ' ' : '') + t.text;
    if (t.color === 'yellowish') row.querySelector('[class^=_pill]').style.backgroundColor = '#FDEF5D';
    row.lastChild.onclick = (e) => { t.done = !t.done; e.target.setAttribute('aria-checked', t.done); fetch('/fake-done?' + t.id); };
    row.lastChild.setAttribute('aria-checked', !!t.done); row.lastChild.setAttribute('aria-label', t.text);
    day.append(row);
  }
}
function go(n) { window.steps++; monday.setDate(monday.getDate() + n); draw(); }
draw();
window.switchTo = (id) => { localStorage.setItem('tweek-last-calendar-id', id); window.all = null; setTimeout(load, 200); };
window.load = () => fetch('/fake-tasks?' + (localStorage.getItem('tweek-last-calendar-id') || 'c1')).then((r) => r.json()).then((list) => { window.all = list; draw(); });
setTimeout(load, 300);
</script>`;

await context.route('https://tweek.so/**', async (route) => {
  const url = new URL(route.request().url());
  if (url.pathname === '/fake-tasks') return route.fulfill({ json: tasks.filter((t) => t.calendarId === url.search.slice(1)) });
  if (url.pathname === '/fake-done') {
    const task = tasks.find((t) => t.id === url.search.slice(1));
    task.done = !task.done;
    return route.fulfill({ body: '' });
  }
  return route.fulfill({ contentType: 'text/html', body: FAKE_WEEK });
});

const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => { errors.push(`dialog: ${d.message()}`); d.dismiss(); });
const shot = (name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
async function step(name, fn) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { console.log(`FAIL ${name}\n${e.message}`); process.exitCode = 1; await shot(`fail-${name.replace(/\W+/g, '-')}`); }
}

await page.goto('https://tweek.so/');
let frame;
// Frames in a shadow root are missing from window.length, so ask the browser.
const until = async (check) => {
  for (let i = 0; i < 100; i++) { if (check()) return; await page.waitForTimeout(50); }
  throw new Error(`Timed out: ${check}`);
};
// The shadow root is closed, so click by position like a person would.
const until2 = async (check) => {
  for (let i = 0; i < 60; i++) { if (await check()) return; await page.waitForTimeout(50); }
  throw new Error(`Timed out: ${check}`);
};
const openView = async (view) => {
  await page.mouse.click({ month: 701, year: 775, settings: 831 }[view], 858);
  await until(() => page.frames().length === 2);
  frame = page.frames()[1];
  await frame.waitForLoadState();
};
// Drops and key presses save before they show, so allow a moment.
const eventually = async (read, expected) => {
  for (let i = 0; i < 40; i++) {
    if (JSON.stringify(await read()) === JSON.stringify(expected)) return;
    await page.waitForTimeout(50);
  }
  assert.deepEqual(await read(), expected);
};
const day = (n) => frame.locator(`.day[data-date="${M}-${pad(n)}"]`);
const status = (text) => frame.locator('#status', { hasText: text }).waitFor();
const ready = async () => {
  await page.waitForTimeout(30);
  await frame.locator('#view[aria-busy=false]').waitFor();
};
const refresh = () => frame.evaluate(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })); });

const weekShown = () => page.evaluate(() => document.querySelector('[data-rfd-droppable-id]').getAttribute('data-rfd-droppable-id'));
await page.evaluate(() => { localStorage.setItem('tweek-last-calendar-id', 'c1'); });
await page.waitForTimeout(1200);
await step('touches the page only once opened, then works at once', async () => {
  assert.equal(await page.evaluate(() => window.steps), 0);
  await openView('month');
  await ready();
  assert.equal(await frame.locator('.day').count(), new Date(Y, now.getMonth() + 1, 0).getDate());
  assert.ok(await frame.locator('.task').count() > 0);
});
await step('saved tasks are out of reach of scripts on the page', async () => {
  const cdp = await context.newCDPSession(page);
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', ({ context: c }) => worlds.push(c));
  await cdp.send('Runtime.enable');
  const world = worlds.find((c) => c.origin.startsWith('chrome-extension://') && c.auxData.type === 'isolated');
  assert.ok(world, 'content script world not found');
  const { result } = await cdp.send('Runtime.evaluate', {
    contextId: world.id, awaitPromise: true, returnByValue: true,
    expression: "chrome.storage.local.get(null).then(() => 'read', (e) => 'blocked: ' + e.message)",
  });
  assert.match(result.value, /^blocked: .*not allowed/);
  await cdp.detach();
});
await step('reading matches Tweek and puts the week back', async () => {
  const start = await weekShown();
  tasks.push({ id: 'fresh', calendarId: 'c1', date: `${M}-12`, text: 'Only on the page', done: false, isoDate: `${M}-12T08:15:00` });
  await page.evaluate(() => load());
  const t0 = Date.now();
  await refresh();
  await day(12).locator('.task', { hasText: 'Only on the page' }).waitFor({ timeout: 15000 });
  await ready();
  console.log(`     month read in ${Date.now() - t0} ms`);
  const key = `tasks:c1:${M}`;
  const read = await frame.evaluate(async (k) => (await chrome.storage.local.get(k))[k].tasks.map((t) => `${t.id}|${t.date}|${t.text}|${t.done}`).sort(), key);
  assert.deepEqual(read, tasks.filter((t) => t.calendarId === 'c1' && t.date.startsWith(M)).map((t) => `${t.id}|${t.date}|${t.text}|${Boolean(t.done)}`).sort());
  await page.waitForTimeout(200);
  assert.equal(await weekShown(), start);
  assert.equal(await page.evaluate(() => window.account), undefined);
  assert.equal(await day(12).locator('.task', { hasText: 'Only on the page' }).locator('.time').textContent(), '08:15 ');
  await shot('page-mode');
});
await step('"+N more" shows every task', async () => {
  const more = frame.locator('.more').first();
  const cell = frame.locator('.day', { has: frame.locator('.more') }).first();
  const date = await cell.getAttribute('data-date');
  await more.click();
  assert.equal(await frame.locator(`[data-date="${date}"] .task`).count(), tasks.filter((t) => t.date === date).length);
  await shot('expanded');
  await page.keyboard.press('Escape');
  assert.equal(await frame.locator('.day.open').count(), 0);
});
await step('the view answers the mouse while Tweek is busy', async () => {
  await page.mouse.move(600, 400);
  await page.waitForTimeout(100);
  await page.evaluate(() => { setTimeout(() => { const end = performance.now() + 700; while (performance.now() < end); }, 20); });
  await page.waitForTimeout(60);
  const start = Date.now();
  for (let i = 0; i < 5; i++) await page.mouse.move(600 + i * 9, 420);
  const took = Date.now() - start;
  assert.ok(took < 300, `${took} ms`);
});
await step('Today on the current month points at today without loading', async () => {
  await frame.locator('#title').click();
  assert.equal(await frame.locator('.day.today.flash').count(), 1);
  await page.waitForTimeout(150);
});
await step('settings icon in Week opens only the settings', async () => {
  await frame.locator('.tabs [data-action=week]').click();
  await until(() => page.frames().length === 1);
  await openView('settings');
  await frame.locator('#settings').waitFor();
  assert.equal(await frame.locator('#app').isVisible(), false);
  await shot('settings-week');
  await frame.locator('#settings-done').click();
  await until(() => page.frames().length === 1);
  await openView('month');
  await ready();
});
await step("follows Tweek's theme, dark mode, text size and week start", async () => {
  const seen = () => frame.evaluate(() => {
    const css = getComputedStyle(document.body);
    return [getComputedStyle(document.body, '::before').backgroundColor, css.color, getComputedStyle(document.documentElement).colorScheme, getComputedStyle(document.querySelector('.task')).height, String(document.querySelectorAll('.blank').length)];
  });
  const blanks = (new Date(Y, now.getMonth(), 1).getDay() + 6) % 7; // week starts on Monday
  assert.equal((await seen())[4], String(blanks));
  await page.evaluate(() => {
    const html = document.documentElement;
    html.className = '_dark';
    html.style.cssText = '--primary-background:#102030;--primary-text:#ffeedd;--primary-accent:#fdef5d';
    document.getElementById('week').dataset.calendarSize = 'compact';
  });
  await until2(async () => (await seen()).join('|') === 'rgb(16, 32, 48)|rgb(255, 238, 221)|dark|22px|' + blanks);
  await shot('themed');
  await page.evaluate(() => { document.documentElement.className = ''; document.documentElement.style.cssText = ''; delete document.getElementById('week').dataset.calendarSize; });
  await until2(async () => (await seen())[0] === 'rgb(255, 255, 255)');
});
await step('dark and narrow layouts', async () => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('month-dark');
  await frame.locator('[data-action=year]').click();
  await page.mouse.move(5, 5);
  await ready();
  await shot('year-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await frame.locator('[data-action=month]').click();
  await page.setViewportSize({ width: 420, height: 800 });
  await page.waitForTimeout(250);
  assert.ok(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll');
  await shot('narrow');
  await page.setViewportSize({ width: 1440, height: 900 });
});
await step('completing a task completes it in Tweek', async () => {
  const task = day(12).locator('.task', { hasText: 'Only on the page' });
  await task.hover();
  await task.locator('input').click();
  await until(() => tasks.find((t) => t.id === 'fresh').done);
});
await step("Tweek's toolbar stays in use: arrows move months, account opens, week stays put", async () => {
  await frame.locator('.tabs [data-action=month]').click();
  await ready();
  await page.waitForTimeout(200);
  const start = await weekShown();
  const press = async (name) => { const b = await page.locator(`[aria-label="${name}"]`).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); };
  const title = await frame.locator('#title').textContent();
  assert.equal(await frame.locator('#steps').isVisible(), false);
  await press('Weiter');
  await until2(async () => await frame.locator('#title').textContent() !== title);
  await press('Zurück');
  await until2(async () => await frame.locator('#title').textContent() === title);
  await ready();
  await page.waitForTimeout(200);
  assert.equal(await weekShown(), start); // reading put the week back
  await press('Neu');
  await until2(async () => await page.evaluate(() => window.account) === 1);
  await page.mouse.move(600, 400);
  await page.waitForTimeout(100);
  await press('Neu'); // jumping straight onto the button counts once
  await until2(async () => await page.evaluate(() => window.account) === 2);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.account), 2);
  await page.mouse.move(600, 400); // off the toolbar, so the view takes the mouse again
  await ready();
});
await step('each calendar keeps its own saved tasks', async () => {
  tasks.push({ id: 'theirs', calendarId: 'c2', date: `${M}-05`, text: 'Theirs', done: false });
  const saved = (id) => frame.evaluate(async (k) => (await chrome.storage.local.get(k))[k], `tasks:${id}:${M}`);
  const shown = () => frame.locator('.day .task').count();
  const mine = await saved('c1');
  const before = await shown();
  await page.evaluate(() => switchTo('c2'));
  await day(5).locator('.task', { hasText: 'Theirs' }).waitFor();
  await ready();
  assert.equal(await shown(), 1);
  await refresh();
  await ready();
  assert.deepEqual((await saved('c2')).tasks.map((t) => t.id), ['theirs']);
  assert.deepEqual(await saved('c1'), mine);
  // Back again: saved tasks at once, without reading the page.
  const steps = await page.evaluate(() => window.steps);
  await page.evaluate(() => switchTo('c1'));
  await until2(async () => await shown() === before);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.steps), steps);
});
await step('a calendar opened in another tab does not count here', async () => {
  const other = await context.newPage();
  await other.goto('https://tweek.so/');
  await other.evaluate(() => switchTo('c2'));
  await page.waitForTimeout(1300);
  assert.ok(await frame.locator('.day .task').count() > 1);
  await other.evaluate(() => switchTo('c1'));
  await other.close();
  await page.bringToFront();
  await page.waitForTimeout(700);
});
await step('year appears week by week, with progress', async () => {
  // Earlier steps may have saved some of it.
  await frame.evaluate(async () => {
    const saved = Object.keys(await chrome.storage.local.get(null));
    await chrome.storage.local.remove(saved.filter((key) => key.startsWith('tasks:')));
  });
  await frame.locator('.tabs [data-action=year]').click();
  await frame.locator('#progress').waitFor();
  const read = () => frame.locator('.mini-grid button:not(.unread)').count();
  const seen = new Set();
  const t0 = Date.now();
  while (await frame.locator('#progress').isVisible()) { seen.add(await read()); if (seen.size === 8) await shot('year-reading'); await page.waitForTimeout(40); }
  console.log(`     year read in ${Date.now() - t0} ms, ${seen.size} updates seen`);
  assert.ok(seen.size > 5, [...seen].join());
  assert.equal(await read(), Y % 4 ? 365 : 366);
  const saved = await frame.evaluate(async (y) => Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith(`tasks:c1:${y}`)).flatMap(([, v]) => v.tasks).length, Y);
  assert.equal(saved, tasks.filter((t) => t.calendarId === 'c1').length);
});
await step('year popup: moving onto it keeps it, leaving closes it; a day opens its month', async () => {
  await frame.locator(`[data-date="${Y}-03-05"]`).hover();
  await frame.locator('#peek').waitFor();
  const box = await frame.locator('#peek').boundingBox();
  await page.mouse.move(box.x + 60, box.y + 20, { steps: 8 });
  await page.waitForTimeout(400);
  assert.ok(await frame.locator('#peek').isVisible());
  await page.mouse.move(5, 450);
  await frame.locator('#peek').waitFor({ state: 'hidden' });
  const steps = await page.evaluate(() => window.steps);
  await frame.locator(`[data-date="${Y}-03-05"]`).click();
  await frame.locator('#title', { hasText: `March ${Y}` }).waitFor();
  await ready();
  assert.equal(await page.evaluate(() => window.steps), steps); // saved, not read again
  await page.keyboard.press('t');
  await ready();
});
await step('switching mid-read mixes nothing', async () => {
  await frame.locator('.tabs [data-action=year]').click();
  await refresh();
  await page.waitForTimeout(250);
  await page.evaluate(() => switchTo('c2'));
  // The old read stops first; the new one starts when the view notices the switch.
  await until2(() => frame.evaluate(async (k) => Boolean((await chrome.storage.local.get(k))[k]), `tasks:c2:${M}`));
  await until2(async () => !await frame.locator('#progress').isVisible());
  await ready();
  const mixed = await frame.evaluate(async () => Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('tasks:c2:')).flatMap(([, v]) => v.tasks).map((t) => t.id));
  assert.deepEqual(mixed, ['theirs']);
  await page.evaluate(() => switchTo('c1'));
  await ready();
  await page.waitForTimeout(700);
  await until2(async () => !await frame.locator('#progress').isVisible());
});
await step('leaving mid-read stops it and restores the week', async () => {
  const start = await weekShown();
  await refresh();
  await page.waitForTimeout(700);
  await frame.locator('.tabs [data-action=week]').click();
  await until(() => page.frames().length === 1);
  await page.waitForTimeout(1500);
  assert.equal(await weekShown(), start);
  const steps = await page.evaluate(() => window.steps);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.steps), steps);
});
await step('unfamiliar page: says so, reads nothing, keeps saved tasks', async () => {
  await page.evaluate(() => { document.querySelector('[aria-label=Weiter]').ariaLabel = 'Mystery'; });
  await openView('month');
  await refresh();
  await status('looks different');
  assert.ok(await frame.locator('.task').count() > 0);
  await page.evaluate(() => { document.querySelector('[aria-label=Mystery]').ariaLabel = 'Weiter'; });
});
await step('delete saved data: asks again, then reads anew', async () => {
  await frame.locator('.tabs .gear').click();
  await shot('settings');
  await frame.locator('#erase').click();
  assert.equal(await frame.locator('#erase').textContent(), 'Delete tasks and settings here?');
  await frame.locator('#erase').click();
  await page.waitForTimeout(300);
  await ready();
  assert.ok(await frame.locator('.task').count() > 0);
  assert.equal(await frame.locator('#settings').isVisible(), false);
});
await step('no script errors, no task text run as HTML', async () => assert.deepEqual(errors, []));
await context.close();
