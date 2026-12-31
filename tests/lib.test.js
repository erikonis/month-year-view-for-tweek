import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../src/lib/dates.js';
import * as t from '../src/lib/tasks.js';
import { createStore } from '../src/lib/store.js';
import { DEFAULT_LOOK, cleanLook, readableOn } from '../src/lib/look.js';
import { createPage } from '../src/lib/page.js';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// shared.js is a classic script, because content scripts cannot be modules.
const shared = vm.runInThisContext(`${readFileSync(new URL('../src/shared.js', import.meta.url))}; ({ clock, noteOf, noteText })`);

function memory() {
  const data = {};
  return {
    data,
    get: async (keys) => structuredClone(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]]))),
    set: async (items) => { Object.assign(data, structuredClone(items)); },
  };
}
const task = (id, date, extra) => ({ id, calendarId: 'c', text: id, done: false, date, ...extra });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('months: arithmetic, lengths, blanks', () => {
  assert.equal(d.addMonths('2026-12', 1), '2027-01');
  assert.equal(d.addMonths('2026-01', -1), '2025-12');
  assert.equal(d.daysInMonth('2028-02'), 29);
  assert.equal(d.daysInMonth('2026-02'), 28);
  assert.equal(d.leadingBlanks('2026-12', 1), 1); // 1 Dec 2026 is a Tuesday
  assert.equal(d.leadingBlanks('2026-12', 0), 2);
  assert.equal(d.leadingBlanks('2026-12', 6), 3);
  assert.deepEqual(d.weekdayNames(1), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
});

test('fetch windows never exceed 92 days and cover each month once', () => {
  for (let start = 0; start < 48; start++) {
    const months = Array.from({ length: 12 }, (_, i) => d.addMonths('2026-01', start + i));
    const windows = d.fetchWindows(months);
    assert.deepEqual(windows.flatMap((w) => w.months), months);
    for (const w of windows) assert.ok((Date.parse(w.to) - Date.parse(w.from)) / 864e5 + 1 <= 92);
  }
  assert.equal(d.fetchWindows(['2026-01', '2026-03']).length, 2);
});

test('task rules', () => {
  assert.equal(t.canMove(task('a', '2026-12-01')), true);
  assert.equal(t.canMove(task('a', '2026-12-01', { repeats: true })), false);
  assert.equal(t.canMove(task('a', '2026-12-01', { pending: true })), false);
  assert.equal(t.colorOf({}), null);
  assert.equal(t.colorOf({ highlight: 'url(evil)' }), null);
  assert.equal(t.colorOf({ highlight: '#FDEF5D' }).text, '#000000');
  assert.equal(t.colorOf({ highlight: '#CD2C54' }).text, '#FFFFFF');
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 20].map(t.level), [0, 1, 2, 2, 3, 3, 4, 4]);
});

test('store: caches, respects age, splits by month', async () => {
  let calls = 0; let time = 1000;
  const page = { tasks: async () => { calls++; return [task('a', '2026-11-30'), task('b', '2026-12-01')]; } };
  const store = createStore({ page, storage: memory(), now: () => time });
  assert.equal(await store.sync('c', ['2026-11', '2026-12'], 100), true);
  assert.equal(calls, 1);
  assert.deepEqual((await store.load('c', ['2026-12'])).tasks.map((x) => x.id), ['b']);
  time = 1050;
  await store.sync('c', ['2026-12'], 100);
  assert.equal(calls, 1);
  time = 1100;
  await store.sync('c', ['2026-12'], 100);
  assert.equal(calls, 2);
  assert.equal((await store.load('c', ['2027-01'])).at, 0);
});

test('store: one failed window keeps the others', async () => {
  const page = { tasks: async (_, from) => { if (from === '2026-04-01') throw new Error('boom'); return [task('a', from)]; } };
  const store = createStore({ page, storage: memory() });
  await assert.rejects(store.sync('c', d.yearMonths(2026), 0), /boom/);
  assert.equal((await store.load('c', d.yearMonths(2026))).tasks.length, 3);
});

test('store: move across months, then roll back on failure', async () => {
  const page = { tasks: async () => [task('a', '2026-11-30')], update: async () => {} };
  const store = createStore({ page, storage: memory() });
  await store.sync('c', ['2026-11', '2026-12'], 0);
  await store.update(task('a', '2026-11-30'), { date: '2026-12-05' });
  assert.equal((await store.load('c', ['2026-11'])).tasks.length, 0);
  assert.equal((await store.load('c', ['2026-12'])).tasks[0].date, '2026-12-05');
  page.update = async () => { throw new Error('no'); };
  await assert.rejects(store.update(task('a', '2026-12-05'), { date: '2026-11-01' }), /no/);
  assert.equal((await store.load('c', ['2026-11', '2026-12'])).tasks[0].date, '2026-12-05');
});

test('store: add gets the real id; failed add and failed remove restore', async () => {
  const page = { tasks: async () => [], create: async () => ({ id: 'real' }), remove: async () => { throw new Error('no'); } };
  const store = createStore({ page, storage: memory() });
  await store.sync('c', ['2026-12'], 0);
  await store.add('c', '2026-12-05', 'hi');
  let { tasks } = await store.load('c', ['2026-12']);
  assert.deepEqual(tasks, [{ calendarId: 'c', date: '2026-12-05', text: 'hi', done: false, id: 'real' }]);
  await assert.rejects(store.remove(tasks[0]));
  page.create = async () => { throw new Error('no'); };
  await assert.rejects(store.add('c', '2026-12-05', 'again'));
  ({ tasks } = await store.load('c', ['2026-12']));
  assert.deepEqual(tasks.map((x) => x.id), ['real']);
});

test('store: a fetch overlapping an edit cannot undo it', async () => {
  let gate;
  const page = { tasks: async () => { await gate?.promise; return [task('a', '2026-12-01')]; }, update: async () => {} };
  const store = createStore({ page, storage: memory() });
  await store.sync('c', ['2026-12'], 0);
  gate = deferred();
  const syncing = store.sync('c', ['2026-12'], 0);
  await new Promise((r) => setTimeout(r, 5));
  await store.update(task('a', '2026-12-01'), { done: true });
  gate.resolve();
  assert.equal(await syncing, false); // tells the caller to load again
  assert.equal((await store.load('c', ['2026-12'])).tasks[0].done, true);
});

test('store: a moved task stays put; a refetch takes the order of Tweek', async () => {
  let list = ['a', 'b', 'c'];
  const page = { tasks: async () => list.map((id) => task(id, '2026-12-01')), place: async () => null };
  const store = createStore({ page, storage: memory() });
  await store.sync('c', ['2026-12'], 0);
  const ids = async () => (await store.load('c', ['2026-12'])).tasks.map((x) => x.id);
  assert.deepEqual(await ids(), ['a', 'b', 'c']);
  await store.move(task('c', '2026-12-01'), '2026-12-01', 'a', ['c', 'a', 'b']);
  assert.deepEqual(await ids(), ['c', 'a', 'b']);
  list = ['a', 'new', 'b', 'c'];
  await store.sync('c', ['2026-12'], 0);
  assert.deepEqual(await ids(), ['a', 'new', 'b', 'c']);
});

test('store: recent refetches only later days, and everything once a week', async () => {
  const asked = [];
  let time = 1e12;
  const all = [task('old', '2026-12-02'), task('new', '2026-12-20')];
  const page = { tasks: async (_, from, to) => { asked.push(from); return all.filter((x) => x.date >= from && x.date <= to); } };
  const store = createStore({ page, storage: memory(), now: () => time });
  const recent = { recent: '2026-12-19' };
  await store.sync('c', ['2026-12'], 0, recent); // nothing cached yet: full
  all.pop();
  await store.sync('c', ['2026-12'], 0, recent);
  assert.deepEqual((await store.load('c', ['2026-12'])).tasks.map((x) => x.id), ['old']);
  time += 8 * 864e5;
  await store.sync('c', ['2026-12'], 0, recent);
  assert.deepEqual(asked, ['2026-12-01', '2026-12-19', '2026-12-01']);
});

test('page: streams weeks, sends every change through the page', async () => {
  const log = [];
  const rows = [{ id: 'a', date: '2026-12-01', text: 'a', repeats: true }, { id: 'b', date: '2026-12-02', text: 'b', time: '12:00 PM', highlight: '#fdef5d' },
    { id: 'bad', date: 'someday', text: 'x' }, { id: 7, date: '2026-12-02', text: 'x' }];
  const ask = async (type, details, onWeek) => {
    if (type === 'read') { onWeek({ rows, dates: ['2026-12-01', '2026-12-02', 'junk'] }); return rows; }
    assert.equal(details.calendar, 'c1');
    delete details.calendar;
    log.push(details);
    return details.action === 'add' ? { id: 'n', date: details.date, text: 'Call', time: '17:00' } : details.action === 'done' ? ['b', 'a'] : details.action === 'place' ? ['a', 'b', 7] : undefined;
  };
  const weeks = [];
  const store = createStore({ page: createPage({ ask, calendar: 'c1', onWeek: (tasks, days) => weeks.push([tasks.length, days]) }), storage: memory() });
  await store.sync('c1', ['2026-12'], 0);
  assert.deepEqual(weeks, [[2, ['2026-12-01', '2026-12-02']]]);
  const [a, b] = (await store.load('c1', ['2026-12'])).tasks;
  assert.deepEqual([t.canMove(a), t.canMove(b), b.time, t.colorOf(b).background], [false, true, '12:00 PM', '#fdef5d']);
  await store.add('c1', '2026-12-02', 'Call at 5pm');
  await store.move(b, '2026-12-01', 'a', ['b', 'a']);
  // Tweek chose another place: its order wins and the move stands.
  assert.deepEqual((await store.load('c1', ['2026-12'])).tasks.filter((x) => x.date === '2026-12-01').map((x) => x.id), ['a', 'b']);
  await store.update(a, { done: true });
  await store.remove({ ...b, date: '2026-12-01' });
  assert.deepEqual(log, [
    { action: 'add', date: '2026-12-02', text: 'Call at 5pm' },
    { action: 'place', id: 'b', date: '2026-12-02', to: '2026-12-01', beforeId: 'a' },
    { action: 'done', id: 'a', date: '2026-12-01', done: true },
    { action: 'delete', id: 'b', date: '2026-12-01' }]);
  const saved = (await store.load('c1', ['2026-12'])).tasks;
  assert.deepEqual(saved.map((x) => [x.id, x.text]), [['a', 'a'], ['n', 'Call']]);
  await assert.rejects(store.update(a, { date: '2026-12-09' }), /cannot be moved/);
});

test('look: keeps valid Tweek settings, falls back on anything else', () => {
  const look = { dark: true, paper: '#1A2B3C', text: '#fff', accent: '#fdef5d', compact: true, weekStart: 0 };
  assert.deepEqual(cleanLook(look), { ...look, paper: '#1a2b3c' });
  assert.deepEqual(cleanLook({ paper: 'url(x)', text: '#fff', accent: 'red;', weekStart: 9 }), DEFAULT_LOOK);
  assert.deepEqual(cleanLook(null), DEFAULT_LOOK);
  assert.deepEqual([readableOn('#fdef5d'), readableOn('#5167f4'), readableOn('#fff')], ['#000', '#fff', '#000']);
});

test('clock: Tweek times to 24 hours', () => {
  assert.deepEqual(['12:00 AM', '12:30 PM', '9:05 PM', '9:05', '23:59', '', null, 'noon', '25:00'].map(shared.clock),
    ['00:00', '12:30', '21:05', '09:05', '23:59', '', '', '', '']);
});

test('clock: the ways other languages write a time, and what people type', () => {
  for (const language of ['en-US', 'en-CA', 'cs', 'de', 'es', 'fi', 'fr', 'hi', 'it', 'ja', 'ko', 'lt', 'nl', 'pl', 'pt', 'ru', 'sv', 'tr', 'uk', 'zh']) {
    for (const hourCycle of ['h12', 'h23']) {
      const format = new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit', hourCycle });
      const shown = [[0, 5], [9, 30], [12, 0], [21, 7]].map(([h, m]) => format.format(new Date(2026, 0, 1, h, m)));
      assert.deepEqual(shown.map(shared.clock), ['00:05', '09:30', '12:00', '21:07'], `${language} ${shown}`);
    }
  }
  assert.deepEqual(['9pm', '9 p', '9', '21.30', '9:5', '930', '9:30 x', '13:00 PM', '9:75'].map(shared.clock),
    ['21:00', '21:00', '09:00', '21:30', '', '', '', '', '']);
});

test('note: keeps formatting, drops the rest, and says when something would be lost', () => {
  const text = (data) => ({ nodeType: 3, data });
  const node = (localName, attributes, ...childNodes) => ({
    nodeType: 1, localName, childNodes,
    attributes: Object.entries(attributes).map(([name, value]) => ({ name, value })),
    getAttribute: (name) => attributes[name] ?? null,
  });
  const read = (...children) => shared.noteOf(node('div', {}, ...children));
  const rich = read(
    node('div', {}, text('a '), node('b', {}, text('bold')), node('a', { href: 'https://x.org', target: '_blank', rel: 'noopener' }, text('x'))),
    node('ul', {}, node('li', {}, node('p', {}, text('one'), node('br', { class: 'ProseMirror-trailingBreak' })))));
  assert.deepEqual(rich, { exact: true, tree: [
    ['p', ['a ', ['strong', ['bold']], ['a', ['x'], 'https://x.org']]],
    ['ul', [['li', [['p', ['one']]]]]]] });
  assert.equal(shared.noteText(rich.tree), 'a boldxone');
  assert.deepEqual(read(node('p', {}, node('a', { href: 'javascript:alert(1)' }, text('x')))), { exact: false, tree: [['p', ['x']]] });
  assert.deepEqual(read(node('p', {}, node('img', { src: 'x', onerror: 'y' }), text('t'))), { exact: false, tree: [['p', ['t']]] });
  // An empty line in a page needs a break to be visible.
  assert.deepEqual(read(node('p', {}, node('br', {})), node('p', {}, text('a'), node('br', {}))).tree, [['p', []], ['p', ['a', ['br', []]]]]);
  // Browsers put a new list inside the paragraph it was made from.
  assert.deepEqual(read(node('p', {}, text('a'), node('ul', {}, node('li', {}, text('b'))), text('c'))).tree,
    [['p', ['a']], ['ul', [['li', ['b']]]], ['p', ['c']]]);
  assert.equal(read(node('ul', { 'data-type': 'taskList' }, node('li', {}, text('t')))).exact, false);
});

test('page: colour, time and note come back as Tweek shows them', async () => {
  const log = [];
  const ask = async (type, { action, ...details }) => {
    log.push([action, details]);
    return { color: '#cd2c54', time: { time: '9:15 PM', order: ['b', 'a'] }, note: true, someday: undefined,
      below: { row: { id: 'n', date: '2026-12-01', text: 'New' }, order: ['a', 'n', 'b'] },
      copy: { id: 'k', date: '2026-12-02', text: 'a', time: '9:15 PM' } }[action];
  };
  const store = createStore({ page: { ...createPage({ ask, calendar: 'c' }), tasks: async () => [task('a', '2026-12-01'), task('b', '2026-12-01')] }, storage: memory() });
  await store.sync('c', ['2026-12'], 0);
  const all = async () => (await store.load('c', ['2026-12'])).tasks;
  const note = { before: [], after: [['p', ['hi']]] };
  await store.update((await all())[0], { highlight: '#CD2C54', time: '21:15', note });
  let [b, a] = await all();
  assert.deepEqual([b.id, a.id, a.time, a.highlight, a.note], ['b', 'a', '9:15 PM', '#cd2c54', true]);
  assert.deepEqual(log.map(([action]) => action), ['color', 'time', 'note']);
  assert.deepEqual(log[2][1].after, note.after);
  await store.addBelow(a, 'New');
  assert.deepEqual((await all()).map((x) => x.id), ['a', 'n', 'b']);
  await store.copy(a, '2026-12-02');
  assert.deepEqual((await all()).filter((x) => x.date === '2026-12-02').map((x) => [x.id, x.time, x.pending]), [['k', '9:15 PM', undefined]]);
  await store.someday(a);
  assert.deepEqual((await all()).map((x) => x.id), ['n', 'b', 'k']);
  await assert.rejects(store.update({ ...b, repeats: true }, { time: '10:00' }), /repeat/i);
});
