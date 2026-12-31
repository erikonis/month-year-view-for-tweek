import * as dates from './lib/dates.js';
import { DEFAULT_LOOK, cleanLook, readableOn } from './lib/look.js';
import { canMove, colorOf, level } from './lib/tasks.js';
import { createMotion } from './lib/motion.js';
import { createStore } from './lib/store.js';
import { createPage } from './lib/page.js';

const MINUTE = 60_000;
const MAX_AGE = { month: 30 * MINUTE, year: 7 * 24 * 60 * MINUTE };
// Sizes from view.css
const row = () => (state.look.compact ? 22 : 26); // same as --row in view.css
const dayHead = () => (state.look.compact ? 30 : 34); // same as --head
const WEEK_GAP = 12;
const WEEK_MIN = 138;
const TABS = 72;

const $ = (id) => document.getElementById(id);
const storage = chrome.storage.local;
const embedded = window.parent !== window;
const bare = location.hash === '#settings'; // opened from the settings icon in Week
document.documentElement.classList.toggle('bare', bare);

const state = {
  view: location.hash === '#year' ? 'year' : 'month',
  month: dates.monthOf(dates.todayISO()),
  look: DEFAULT_LOOK,
  calendarId: null,
  tasks: [],
  at: 0,
  loading: false,
  problem: '',
  live: new Map(), // date -> tasks, as they are read from the page
  adding: null, // { date, text, after: task or undefined }
  open: null, // date showing all its tasks
  dragging: null, // task
};
let store;
let loadId = 0;
let rendering = false;
const show = createMotion($('view'));

/* global clock, noteOf, noteNodes, noteText, unnest -- from shared.js, a classic script */

// ---------- helpers

function el(tag, props = {}, ...children) {
  const { dataset, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  Object.assign(node.dataset, dataset);
  node.append(...children.filter((c) => c != null && c !== ''));
  return node;
}

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
}

const year = () => state.month.slice(0, 4);
const visibleMonths = () => (state.view === 'year' ? dates.yearMonths(year()) : [state.month]);

function byDate() {
  const map = new Map();
  for (const task of state.tasks) {
    if (!map.has(task.date)) map.set(task.date, []);
    map.get(task.date).push(task);
  }
  return map;
}

// ---------- Tweek's appearance settings

function applyLook(value) {
  const look = cleanLook(value);
  state.look = look;
  const root = document.documentElement;
  const set = (name, color) => (color ? root.style.setProperty(name, color) : root.style.removeProperty(name));
  root.style.colorScheme = look.dark === null ? '' : look.dark ? 'dark' : 'light';
  root.classList.toggle('compact', look.compact);
  set('--paper', look.paper);
  set('--text', look.text);
  set('--blue', look.accent);
  set('--on-blue', look.accent && readableOn(look.accent));
}

// Id of the calendar open in Tweek; empty if unknown, as in our own tab.
let tweekCalendar = '';

/** Returns whether Tweek switched to another calendar. */
function followCalendar(id) {
  const known = typeof id === 'string' && /^[\w-]{1,128}$/.test(id) ? id : '';
  const changed = known !== tweekCalendar;
  tweekCalendar = known;
  return changed;
}

const sentLook = new URLSearchParams(location.search).get('look');
if (sentLook) {
  applyLook(JSON.parse(sentLook));
  followCalendar(JSON.parse(sentLook).calendar);
}
// In our own tab there is no Tweek page to ask, so use what it last showed.
else storage.get('look').then(({ look }) => {
  if (!look) return;
  applyLook(look);
  if (!$('app').hidden) render();
});

// ---------- working through Tweek's page

const TWEEK = 'https://tweek.so';
const requests = new Map();
let requestId = 0;

const post = (message) => embedded && window.parent.postMessage(message, TWEEK);

/** Ask content.js to read or change something on Tweek's page. */
function ask(type, details, onWeek) {
  if (!embedded) return Promise.reject(new Error("Tweek's page can only be used from the tabs on tweek.so."));
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    requests.set(id, { resolve, reject, onWeek });
    post({ type, id, details });
    waitForPage();
  });
}

// Tweek's own toolbar shows through a hole in our background: [left, top, right, bottom].
let hole = null;
function setHole(box) {
  hole = !bare && Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) ? box : null;
  const { style } = document.documentElement;
  const [l, t, r, b] = hole ?? [];
  style.setProperty('--hole', hole
    ? `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)` : 'none');
  style.setProperty('--toolbar', `${hole ? Math.max(0, innerWidth - l - 24) : 0}px`);
  $('steps').hidden = Boolean(hole);
}
if (embedded) setHole(JSON.parse(new URLSearchParams(location.search).get('hole') ?? 'null'));

const overHole = ({ clientX: x, clientY: y }) => hole && !document.querySelector('dialog[open]')
  && x >= hole[0] && y >= hole[1] && x < hole[2] && y < hole[3];
document.addEventListener('mousemove', (e) => { if (overHole(e)) post({ type: 'through', on: true }); });
document.addEventListener('click', (e) => {
  if (e.isTrusted && e.detail && overHole(e)) post({ type: 'press', x: e.clientX, y: e.clientY });
});

let silence;
function waitForPage() {
  clearTimeout(silence);
  if (!requests.size) return;
  silence = setTimeout(() => {
    for (const { reject } of requests.values()) reject(new Error("Tweek's page did not answer. Reload Tweek and try again."));
    requests.clear();
  }, 20_000);
}

window.addEventListener('message', (event) => {
  if (event.source !== window.parent || event.origin !== TWEEK) return;
  const { type, by, box, look, text, id, week, result, error } = event.data ?? {};
  if (type === 'look') {
    applyLook(look);
    storage.set({ look: state.look });
    if (followCalendar(look?.calendar) && !bare) {
      Object.assign(state, { adding: null, open: null });
      start();
    } else if (!$('app').hidden) render();
  }
  if (type === 'step' && !$('app').hidden) step(by < 0 ? -1 : 1);
  if (type === 'toolbar') setHole(box);
  if (type === 'typed') typed(String(text));
  const request = requests.get(id);
  if (!request) return;
  if (week) request.onWeek(week);
  else {
    requests.delete(id);
    if (error) request.reject(new Error(String(error)));
    else request.resolve(result);
  }
  waitForPage();
});

// The browser forgets our focused field when Tweek takes the focus.
let lastField = null;
document.addEventListener('focusin', (e) => { lastField = e.target; });
const lostField = () => (document.activeElement === document.body && lastField?.checkVisibility() ? lastField : null);
window.addEventListener('focus', () => lostField()?.focus({ preventScroll: true }));

/** Add what was typed while Tweek had the focus for a moment. Without it, execCommand does nothing. */
function typed(text) {
  const field = lostField() ?? document.activeElement;
  if (field?.matches('textarea, .new')) field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end');
  else if (field === note && note.isContentEditable && getSelection().rangeCount) {
    const range = getSelection().getRangeAt(0);
    range.deleteContents();
    range.insertNode(document.createTextNode(text));
    getSelection().collapse(range.endContainer, range.endOffset);
  } else return;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

let liveTimer = null;
/** Show each week as soon as it is read. */
function showWeek(tasks, days) {
  if (!state.loading) return;
  for (const date of days) state.live.set(date, tasks.filter((t) => t.date === date));
  // Weeks come faster than they are worth drawing.
  liveTimer ??= setTimeout(() => {
    liveTimer = null;
    if (!state.loading) return;
    state.tasks = withLive(state.tasks);
    render();
  }, 100);
}

const withLive = (tasks) => (state.live.size
  ? [...tasks.filter((t) => !state.live.has(t.date)),
    ...[...state.live].flatMap(([date, list]) => (visibleMonths().includes(dates.monthOf(date)) ? list : []))]
  : tasks);

// ---------- loading

async function showCached() {
  const id = loadId;
  const { tasks, at } = await store.load(state.calendarId, visibleMonths());
  if (id !== loadId) return;
  Object.assign(state, { tasks: withLive(tasks), at });
  render();
}

/** Months fetched before Tweek's own page was last used may be out of date. */
async function monthAge() {
  const { usedTweekAt = 0 } = await storage.get('usedTweekAt');
  return Math.min(MAX_AGE.month, Math.max(1, Date.now() - usedTweekAt));
}

/** Loading the current month again skips days more than a week old. */
const recent = () => {
  const from = dates.addDays(dates.todayISO(), -7);
  const start = `${dates.monthOf(dates.todayISO())}-01`;
  return from > start ? from : start;
};

/** force: read everything shown again, however recent. */
async function reload({ force = false } = {}) {
  const id = ++loadId;
  post({ type: 'cancel' });
  const { calendarId, view } = state;
  const months = visibleMonths();
  Object.assign(state, { loading: true, problem: '', live: new Map() });
  await showCached();
  let problem = '';
  try {
    const now = dates.monthOf(dates.todayISO());
    const syncAll = async () => {
      let kept = true;
      if (force) kept = await store.sync(calendarId, months, 0);
      else if (view === 'year' && months.includes(now)) {
        kept = await store.sync(calendarId, [now], await monthAge(), { recent: recent() });
      }
      return await store.sync(calendarId, months, view === 'year' ? MAX_AGE.year : await monthAge(), { recent: recent() }) && kept;
    };
    // An edit made while loading drops what was loaded, so load again.
    for (let i = 0; i < 4 && id === loadId && !await syncAll(); i++);
  } catch (error) {
    problem = error.message;
  }
  if (id !== loadId) return;
  Object.assign(state, { loading: false, problem, live: new Map() });
  await showCached();
}

function go(change) {
  Object.assign(state, { adding: null, open: null }, change);
  $('peek').hidden = true;
  if (!embedded) history.replaceState(null, '', `#${state.view}`);
  reload();
}

// ---------- editing

function showDialog(dialog) {
  post({ type: 'through', on: false }); // dialogs also cover Tweek's toolbar
  dialog.showModal();
  dialog.onclose = () => {
    if (bare) actions.week();
  };
}

async function attempt(action) {
  try {
    await action;
    return true;
  } catch (error) {
    toast(`Not saved. ${error.message}`);
    render(); // undo what the control itself shows, such as a ticked box
    return false;
  }
}

async function addTask(date, text, after) {
  if (!await attempt(after ? store.addBelow(after, text) : store.add(state.calendarId, date, text)) && !state.adding) {
    state.adding = { date, text, after }; // hand the text back
    render();
  }
}

let palette = []; // the colours Tweek offered last
let times = []; // every half hour, written as Tweek writes it
const offerTimes = () => $('times').replaceChildren(...times.map((value) => el('option', { value })));
function onTimes(found) {
  if (!found?.length || JSON.stringify(found) === JSON.stringify(times)) return;
  times = found;
  offerTimes();
  storage.set({ times });
}
storage.get(['palette', 'times']).then((saved) => {
  palette = saved.palette ?? [];
  times = saved.times ?? [];
  offerTimes();
});

/** The note and colours of a task, from its window in Tweek. */
async function details(task) {
  const found = await store.details(task);
  if (JSON.stringify(found.colors) !== JSON.stringify(palette)) {
    palette = found.colors;
    storage.set({ palette });
  }
  return found;
}

/** Colour buttons, with the current colour among them even if Tweek no longer offers it. */
function swatches(current, pick) {
  const now = current?.toUpperCase() ?? '';
  const colors = ['', ...palette, ...(now && !palette.includes(now) ? [now] : [])];
  return colors.map((color) => {
    const button = el('button', {
      type: 'button', ariaLabel: color || 'No colour', title: color || 'No colour', ariaPressed: String(color === now),
      dataset: { color }, onclick: () => pick(color || null),
    });
    button.style.setProperty('--color', color);
    return button;
  });
}

const note = $('note');
const noteNow = () => {
  const { tree } = noteOf(note);
  return noteText(tree).trim() ? unnest(tree) : [];
};
function hintNote(text = 'Add some extra notes here…') {
  if (note.textContent || note.querySelector('li')) delete note.dataset.hint;
  else note.dataset.hint = text;
}
note.oninput = () => {
  // Emptied, it must still have a line to write on.
  if (!note.firstElementChild && !note.textContent) note.replaceChildren(...noteNodes([['p', [['br', []]]]]));
  hintNote();
};
note.onpaste = (e) => {
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
};
note.onclick = (e) => {
  const link = e.target.closest('a[href]');
  if (link) window.open(link.href, '_blank', 'noopener');
};
document.execCommand('defaultParagraphSeparator', false, 'p');
// On mousedown, so that the note keeps the selection.
$('format').onmousedown = (e) => e.preventDefault();
$('format').onclick = (e) => {
  const command = e.target.closest('[data-command]')?.dataset.command;
  if (!command) return;
  note.focus();
  document.execCommand(command);
  hintNote();
};

/** draft: a note that could not be saved, to try again. */
function openEditor(task, draft) {
  const form = $('editor').querySelector('form');
  const { text, date, time, done } = form.elements;
  const allowed = canMove(task);
  text.value = task.text;
  date.value = task.date;
  done.checked = Boolean(task.done);
  time.value = task.time ?? ''; // as Tweek writes it
  text.disabled = done.disabled = date.disabled = time.disabled = !allowed;
  form.querySelector('[value=save]').hidden = !allowed;
  $('delete').hidden = !allowed;
  $('delete').textContent = 'Delete';
  $('editor-hint').textContent = task.repeats ? 'This task repeats. You can complete it here; change it in Week.' : '';

  const timed = () => {
    $('no-time').hidden = !allowed || !time.value;
    const wrong = time.value.trim() && time.value !== task.time && !clock(time.value);
    time.setCustomValidity(wrong ? `Write a time like ${times[19] ?? '9:30'} or ${times[43] ?? '21:30'}.` : '');
  };
  time.oninput = timed;
  time.onfocus = () => time.select();
  $('no-time').onclick = () => { time.value = ''; timed(); };
  timed();

  let color = task.highlight?.toUpperCase() ?? null;
  const showColors = () => {
    $('colors').hidden = !allowed || !palette.length;
    $('colors').replaceChildren(...swatches(color, (picked) => { color = picked; showColors(); }));
  };
  showColors();

  // The week shows only that there is a note, so Tweek's task window has to be opened
  // for its text. Without one, writing can start at once.
  const view = editing = {}; // this opening of the window
  let before = []; // the note in Tweek
  let start = [];
  const fill = (tree, editable, hint) => {
    note.replaceChildren(...noteNodes(tree.length ? tree : [['p', []]]));
    for (const line of note.querySelectorAll(':is(p, h1, h2, h3, li):empty')) line.append(el('br'));
    note.contentEditable = editable;
    note.ariaBusy = null;
    hintNote(hint);
  };
  fill(draft ?? [], allowed && !task.note, task.note ? 'Loading the note…' : allowed ? undefined : 'No note');
  if (task.note) note.ariaBusy = 'true';
  details(task).then((found) => {
    if (editing !== view) return;
    showColors();
    const touched = noteNow().length > 0;
    before = found.note.tree;
    if (draft || (touched && !task.note)) {
      if (noteText(before).trim()) $('editor-hint').textContent = 'Tweek already has a note for this task. Saving yours replaces it.';
      if (draft) note.contentEditable = true;
      note.ariaBusy = null;
      return;
    }
    const editable = allowed && found.note.exact;
    if (note.ariaBusy || noteText(before).trim() || !editable) {
      fill(noteText(before).trim() ? before : [], editable, editable ? undefined : 'No note');
      start = noteNow();
    }
    if (allowed && !found.note.exact) $('editor-hint').textContent = 'This note has something that can only be changed in Week.';
  }).catch((error) => {
    if (editing !== view) return;
    note.ariaBusy = null;
    if (task.note) hintNote('The note could not be read. Open it in Week.');
    $('editor-hint').textContent ||= error.message;
  });

  $('delete').onclick = () => {
    if ($('delete').textContent === 'Delete') {
      $('delete').textContent = 'Delete for good?';
      return;
    }
    $('editor').close();
    attempt(store.remove(task));
  };
  text.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault(); // titles are one line; Enter saves
    form.requestSubmit(form.querySelector('[value=save]'));
  };
  form.onsubmit = () => {
    const patch = {};
    const title = text.value.replace(/\s+/g, ' ').trim();
    if (title && title !== task.text) patch.text = title;
    if (done.checked !== Boolean(task.done)) patch.done = done.checked;
    if (date.value && date.value !== task.date) patch.date = date.value;
    const at = time.value.trim();
    if (at !== (task.time ?? '') && (!at || clock(at) !== clock(task.time))) patch.time = clock(at) || null;
    if (color !== (task.highlight?.toUpperCase() ?? null)) patch.highlight = color;
    const written = noteNow();
    if (note.isContentEditable && JSON.stringify(written) !== JSON.stringify(start)) patch.note = { before, after: written };
    if (Object.keys(patch).length) save(task, patch);
  };
  showDialog($('editor'));
  $('editor').addEventListener('close', () => { if (editing === view) editing = null; }, { once: true });
}

let editing = null; // the current opening of the task window

async function save(task, patch) {
  if (await attempt(store.update(task, patch))) return;
  if (patch.note && !document.querySelector('dialog[open]')) openEditor(task, patch.note.after); // hand the text back
  // Part of the change may have been made.
  if (Object.keys(patch).length > 1) reload({ force: true });
}

// ---------- right-click menu

const menu = $('menu');
const menuOpen = () => menu.matches(':popover-open');

/** Show a page of the menu. entries: [name, action, how], or an element. how: 'leads' to another page, or 'stays' open. */
function fillMenu(entries) {
  menu.replaceChildren(...entries.map((entry) => {
    if (!Array.isArray(entry)) return entry;
    const [name, action, how] = entry;
    return el('button', {
      type: 'button', role: 'menuitem', className: `${how === 'leads' ? 'leads' : ''}${name === 'Delete' ? ' danger' : ''}`,
      onclick: (e) => {
        if (!how) menu.hidePopover();
        action(e.currentTarget);
      },
    }, name);
  }));
  menu.querySelector('button, input')?.focus();
}

function openMenu(task, anchor, x, y) {
  const { date } = task;
  const today = dates.todayISO();
  const change = (patch) => attempt(store.update(task, patch));
  const add = ['Add below', () => {
    state.adding = { date, text: '', after: task };
    render();
  }];
  const choose = (name, action) => () => {
    const input = el('input', { type: 'date', value: date, ariaLabel: 'Date' });
    const go = () => {
      if (!input.value) return;
      menu.hidePopover();
      action(input.value);
    };
    input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    fillMenu([input, el('button', { type: 'button', role: 'menuitem', onclick: go }, name)]);
    input.focus();
  };
  const days = (action, name) => [
    date !== today && ['To today', () => action(today)],
    ['Next day', () => action(dates.addDays(date, 1))],
  ].filter(Boolean).concat(name === 'Move' ? [['Next week', () => action(dates.addDays(date, 7))]] : [],
    [['Choose date', choose(name, action), 'leads']]);
  const move = (to) => to !== date && change({ date: to });
  const copy = (to) => attempt(store.copy(task, to));
  const colors = () => {
    const page = () => fillMenu([el('div', { className: 'colors' }, ...swatches(task.highlight, (highlight) => {
      menu.hidePopover();
      if (highlight !== (task.highlight?.toUpperCase() ?? null)) change({ highlight });
    }))]);
    if (palette.length) return page();
    const loading = el('p', { className: 'fine' }, 'Loading…');
    fillMenu([loading]);
    details(task).then(() => { if (loading.isConnected) page(); }, (error) => { loading.textContent = error.message; });
  };
  const main = canMove(task) ? [
    add,
    ['Colour', colors, 'leads'],
    el('hr'),
    ['Move', () => fillMenu([...days(move, 'Move'), el('hr'), ['To Someday', () => attempt(store.someday(task))]]), 'leads'],
    ['Copy', () => fillMenu(days(copy, 'Copy')), 'leads'],
    ['Delete', (button) => {
      button.textContent = 'Delete for good?';
      button.onclick = () => {
        menu.hidePopover();
        attempt(store.remove(task));
      };
    }, 'stays'],
  ] : [add, el('p', { className: 'fine' }, 'This task repeats. Change it in Week.')];
  menu.showPopover();
  fillMenu(main);
  const box = anchor.getBoundingClientRect();
  // From the keyboard there is no useful pointer position.
  const [left, top] = x || y ? [x, y] : [box.left + 8, box.bottom];
  menu.style.left = `${Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(top, innerHeight - menu.offsetHeight - 8))}px`;
  menu.ontoggle = (e) => {
    if (e.newState === 'closed' && (document.activeElement === document.body || menu.contains(document.activeElement))) {
      $('view').querySelector(`[data-id="${CSS.escape(task.id)}"] button`)?.focus({ preventScroll: true });
    }
  };
}

// An automatic popover would close when the right button is released next to it.
document.addEventListener('pointerdown', (e) => { if (menuOpen() && !menu.contains(e.target)) menu.hidePopover(); }, true);

menu.onkeydown = (e) => {
  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!by || e.target.matches('input')) return;
  e.preventDefault();
  const buttons = [...menu.querySelectorAll('button')];
  buttons.at((buttons.indexOf(document.activeElement) + by) % buttons.length).focus();
};

// ---------- month

function taskRow(task) {
  const allowed = !task.pending;
  const color = colorOf(task);
  const { time } = task;
  const label = el('button', {
    type: 'button', title: task.text, disabled: Boolean(task.pending), onclick: () => openEditor(task),
    onkeydown: (e) => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!e.altKey || !by || !allowed) return;
      e.preventDefault();
      nudge(task, by);
    },
  }, el('span', { className: 'pill' },
    el('span', { className: 'label' }, time && el('span', { className: 'time' }, `${time} `), task.text),
    task.repeats ? el('span', { className: 'icon repeat', role: 'img', ariaLabel: 'Repeats' }) : null,
    task.note ? el('span', { className: 'icon note', role: 'img', ariaLabel: 'Has a note' }) : null));
  const row = el('div', { className: 'task', draggable: allowed, dataset: { id: task.id } },
    label,
    el('input', {
      type: 'checkbox', className: 'check', checked: Boolean(task.done), disabled: !allowed, ariaLabel: `Done: ${task.text}`,
      onchange: (e) => attempt(store.update(task, { done: e.target.checked })),
    }));
  row.classList.toggle('done', Boolean(task.done));
  row.classList.toggle('pending', Boolean(task.pending));
  if (color) Object.assign(label.firstElementChild.style, { background: color.background, color: color.text });
  row.oncontextmenu = (e) => {
    if (!allowed) return;
    e.preventDefault();
    openMenu(task, label, e.clientX, e.clientY);
  };
  row.ondragstart = (e) => {
    state.dragging = task;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', task.text);
    const pill = label.firstElementChild;
    const box = pill.getBoundingClientRect();
    e.dataTransfer.setDragImage(pill, Math.max(0, e.clientX - box.left), Math.max(0, e.clientY - box.top));
    // Later, or the browser would take a picture of the hidden row.
    setTimeout(() => {
      if (state.dragging !== task) return;
      row.classList.add('lifted');
      makeRoom(row.closest('.day'), -1);
    });
  };
  row.ondragend = () => {
    if (!state.dragging) return; // dropped: the change redraws the page
    state.dragging = null;
    render();
  };
  return row;
}

/** Shift a day's rows as in Tweek: closed up where the task left, a gap at place `at`. */
function makeRoom(cell, at) {
  let place = 0;
  let removed = 0;
  for (const row of cell.querySelectorAll('.task, .more, .add:not(.full)')) {
    if (row.classList.contains('lifted')) {
      removed = row.offsetHeight;
      continue;
    }
    const added = at >= 0 && place >= at ? state.gap : 0;
    row.style.transform = added - removed ? `translateY(${added - removed}px)` : '';
    place++;
  }
}

const idsOn = (date) => state.tasks.filter((t) => t.date === date).map((t) => t.id);

/** Put a task before another one (null: last), on its own day or a different one. */
async function moveTask(task, date, beforeId) {
  const ids = idsOn(date).filter((id) => id !== task.id);
  const at = beforeId ? ids.indexOf(beforeId) : -1;
  ids.splice(at < 0 ? ids.length : at, 0, task.id);
  if (!await attempt(store.move(task, date, beforeId, ids))) reload({ force: true });
}

function nudge(task, by) {
  const ids = idsOn(task.date);
  const to = ids.indexOf(task.id) + by;
  if (to < 0 || to >= ids.length) return;
  moveTask(task, task.date, by < 0 ? ids[to] : ids[to + 1]);
}

function addInput(date) {
  const input = el('input', {
    className: 'new', value: state.adding.text, ariaLabel: `New task, ${dates.format(date, { day: 'numeric', month: 'long' })}`,
    maxLength: 1000,
  });
  input.oninput = () => { state.adding.text = input.value; };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter' && input.value.trim()) {
      const text = input.value.trim();
      input.value = ''; // typing can continue before the page rebuilds
      const { after } = state.adding;
      state.adding = after ? null : { date, text: '' };
      addTask(date, text, after);
    } else if (e.key === 'Escape') {
      state.adding = null;
      render();
    }
  };
  input.onblur = () => {
    // Leaving the box saves what was typed. Rebuilding the page also blurs it; ignore that.
    if (rendering || !document.hasFocus()) return;
    const text = input.value.trim();
    const { after } = state.adding;
    state.adding = null;
    if (text) addTask(date, text, after);
    else setTimeout(render); // let the click that caused the blur land first
  };
  return input;
}

/** Still waiting for this day, with nothing saved to show meanwhile. */
const unread = (date) => state.loading && !state.at && !state.live.has(date);

function dayCell(date, tasks, capacity) {
  const today = dates.todayISO();
  const open = state.open === date;
  const adding = state.adding?.date === date;
  const room = capacity - (adding ? 1 : 0);
  const shown = open || tasks.length <= room ? tasks : tasks.slice(0, Math.max(0, room - 1));
  const hidden = tasks.length - shown.length;
  const free = open || shown.length + (hidden ? 1 : 0) < capacity;
  const startAdding = () => {
    state.adding = { date, text: '' };
    render();
  };
  const rows = shown.map(taskRow);
  const at = adding && state.adding.after ? shown.findIndex((t) => t.id === state.adding.after.id) : -1;
  if (at >= 0) rows.splice(at + 1, 0, addInput(date));
  const cell = el('section', { className: 'day', ariaLabel: dates.format(date, { weekday: 'long', day: 'numeric', month: 'long' }), dataset: { date } },
    el('div', { className: 'day-inner' },
      el('div', { className: 'day-head' },
        el('div', { className: 'num' }, String(Number(date.slice(8)))),
        el('div', { className: 'weekday' }, date === today ? 'Today' : dates.format(date, { weekday: 'short' }))),
      ...rows,
      hidden ? el('button', { type: 'button', className: 'more', onclick: () => { state.open = date; render(); } }, `+${hidden} more`) : null,
      open ? el('button', { type: 'button', className: 'more', onclick: () => { state.open = null; render(); } }, 'Show less') : null,
      adding && at < 0 ? addInput(date) : null,
      adding ? null : el('button', { type: 'button', className: free ? 'add' : 'add full', ariaLabel: 'Add task', onclick: startAdding })));
  cell.classList.toggle('today', date === today);
  cell.classList.toggle('open', open);
  cell.classList.toggle('unread', unread(date));
  cell.onclick = (e) => {
    if (!e.target.closest('button, input, .task')) startAdding();
  };
  const others = () => [...cell.querySelectorAll('.task:not(.lifted)')];
  /** Place among the day's other tasks for a pointer height. */
  const placeAt = (y) => {
    const list = others();
    let edge = cell.querySelector('.day-head').getBoundingClientRect().bottom;
    const place = list.findIndex((row) => {
      edge += row.offsetHeight;
      return y < edge;
    });
    return place < 0 ? list.length : place;
  };
  cell.ondragover = (e) => {
    const task = state.dragging;
    if (!task || (task.date !== date && !canMove(task))) return;
    e.preventDefault();
    state.gap = row();
    makeRoom(cell, placeAt(e.clientY));
  };
  cell.ondragleave = (e) => {
    if (!cell.contains(e.relatedTarget)) makeRoom(cell, -1);
  };
  cell.ondrop = (e) => {
    e.preventDefault();
    const task = state.dragging;
    state.dragging = null;
    if (!task) return;
    // Below the last visible task means before the first hidden one.
    const place = placeAt(e.clientY);
    const rest = tasks.filter((t) => t.id !== task.id);
    if (task.date === date && tasks[place]?.id === task.id) render();
    else moveTask(task, date, rest[place]?.id ?? null);
  };
  return cell;
}

function monthView() {
  const blanks = dates.leadingBlanks(state.month, state.look.weekStart);
  const days = dates.monthDays(state.month);
  const weeks = Math.ceil((blanks + days.length) / 7);
  const cellHeight = Math.max(WEEK_MIN, ($('view').clientHeight - TABS) / weeks - WEEK_GAP);
  const capacity = matchMedia('(max-width: 700px)').matches ? Infinity : Math.floor((cellHeight - dayHead()) / row());
  const tasks = byDate();
  return [el('div', { className: 'month' },
    ...Array.from({ length: blanks }, () => el('div', { className: 'blank' })),
    ...days.map((date) => dayCell(date, tasks.get(date) ?? [], capacity)))];
}

// ---------- year

let peekTimer;
/** Later, so the mouse can cross the gap between a day and its popup. */
function hidePeek() {
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => { $('peek').hidden = true; }, 200);
}
$('peek').onmouseenter = () => clearTimeout(peekTimer);
$('peek').onmouseleave = hidePeek;

function peek(anchor, date, tasks) {
  clearTimeout(peekTimer);
  const box = $('peek');
  box.onclick = () => anchor.click(); // same as clicking the day
  box.replaceChildren(
    el('strong', {}, dates.format(date, { weekday: 'long', day: 'numeric', month: 'long' })),
    el('ul', {},
      ...tasks.slice(0, 8).map((t) => el('li', { className: t.done ? 'done' : '' }, t.text)),
      tasks.length > 8 ? el('li', {}, `+${tasks.length - 8} more`) : null));
  box.hidden = false;
  const at = anchor.getBoundingClientRect();
  const below = at.bottom + 8 + box.offsetHeight < innerHeight;
  box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${below ? at.bottom + 8 : Math.max(8, at.top - 8 - box.offsetHeight)}px`;
}

function miniMonth(month, tasks) {
  const today = dates.todayISO();
  const name = dates.format(`${month}-01`, { month: 'long' });
  const openMonth = () => go({ view: 'month', month });
  return el('section', { className: month === dates.monthOf(today) ? 'mini now' : 'mini' },
    el('h2', {}, el('button', { type: 'button', onclick: openMonth }, name)),
    el('div', { className: 'mini-grid' },
      ...dates.weekdayNames(state.look.weekStart).map((n) => el('span', { ariaHidden: 'true' }, n[0])),
      ...Array.from({ length: dates.leadingBlanks(month, state.look.weekStart) }, () => el('i')),
      ...dates.monthDays(month).map((date) => {
        const list = tasks.get(date) ?? [];
        const button = el('button', {
          type: 'button', className: `l${level(list.length)}${date === today ? ' today' : ''}${unread(date) ? ' unread' : ''}`, dataset: { date },
          ariaLabel: `${dates.format(date, { day: 'numeric', month: 'long' })}, ${list.length} ${list.length === 1 ? 'task' : 'tasks'}`,
          onclick: () => go({ view: 'month', month, open: list.length ? date : null }),
        }, String(Number(date.slice(8))));
        if (list.length) button.onmouseenter = button.onfocus = () => peek(button, date, list);
        button.onmouseleave = button.onblur = hidePeek;
        return button;
      })));
}

function yearView() {
  const tasks = byDate();
  return [el('div', { className: 'year' }, ...visibleMonths().map((month) => miniMonth(month, tasks)))];
}

// ---------- page

function render() {
  if (state.dragging || $('app').hidden) return; // a rebuild would cancel the drag
  const active = document.activeElement;
  const focused = $('view').contains(active) && {
    date: active.closest('[data-date]')?.dataset.date,
    id: active.closest('[data-id]')?.dataset.id,
    tag: active.localName,
  };
  const title = state.view === 'year' ? year() : dates.format(`${state.month}-01`, { month: 'long', year: 'numeric' });
  if ($('title').textContent !== title) $('title').textContent = title;
  $('status').textContent = state.problem;
  $('view').ariaBusy = state.loading;
  for (const view of ['month', 'year']) {
    document.querySelector(`.tabs [data-action=${view}]`).ariaCurrent = state.view === view ? 'page' : null;
  }
  const days = visibleMonths().flatMap(dates.monthDays);
  $('progress').hidden = !state.loading;
  $('progress').firstElementChild.style.width = `${100 * days.filter((d) => state.live.has(d)).length / days.length}%`;
  rendering = true;
  const isYear = state.view === 'year';
  show({ view: state.view, period: isYear ? year() : state.month }, isYear ? yearView() : monthView());
  const long = [...$('view').querySelectorAll('.label')].filter((label) => label.scrollWidth > label.clientWidth);
  for (const label of long) label.classList.add('long');
  rendering = false;
  const input = $('view').querySelector('.new');
  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  } else if (focused?.date) {
    const cell = $('view').querySelector(`[data-date="${focused.date}"]`);
    const task = focused.id && cell?.querySelector(`[data-id="${CSS.escape(focused.id)}"] ${focused.tag}`);
    (task || (cell?.matches('button') ? cell : cell?.querySelector('.task button, .add')))?.focus({ preventScroll: true });
  }
}

function step(n) {
  go({ month: dates.addMonths(state.month, state.view === 'year' ? n * 12 : n) });
}

const actions = {
  month: () => state.view !== 'month' && go({ view: 'month' }),
  year: () => state.view !== 'year' && go({ view: 'year' }),
  prev: () => step(-1),
  next: () => step(1),
  today() {
    const now = dates.monthOf(dates.todayISO());
    if (!visibleMonths().includes(now)) go({ month: now });
    else if (state.view === 'month') {
      // Already here: point at today instead of loading again.
      const cell = $('view').querySelector('.today');
      cell.scrollIntoView({ block: 'nearest' });
      cell.classList.remove('flash');
      void cell.offsetWidth; // restart the animation
      cell.classList.add('flash');
    }
  },
  refresh() {
    if ($('settings').open) $('settings').close();
    reload({ force: true });
  },
  week() {
    if (embedded) post({ type: 'close' });
    else location.href = `${TWEEK}/`;
  },
  settings: () => openSettings(),
};

const ERASE = 'Delete saved data';

function openSettings() {
  $('refresh').hidden = $('app').hidden;
  $('erase').textContent = ERASE;
  showDialog($('settings'));
}

document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-action]');
  if (button) actions[button.dataset.action]();
  e.target.closest('[data-dismiss]')?.closest('dialog').close();
});

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (menuOpen()) {
    if (e.key === 'Escape') menu.hidePopover();
    return;
  }
  if (e.key === 'Escape') {
    if (state.open) {
      state.open = null;
      render();
    } else if (embedded) actions.week();
    return;
  }
  if ($('app').hidden || e.target.closest('input:not([type=checkbox]), select, textarea')) return;
  const action = { ArrowLeft: 'prev', ArrowRight: 'next', t: 'today', w: 'week', m: 'month', y: 'year', r: 'refresh' }[e.key];
  if (action) actions[action]();
});

$('erase').onclick = async () => {
  if ($('erase').textContent === ERASE) {
    $('erase').textContent = 'Delete tasks and settings here?';
    return;
  }
  await storage.clear();
  if (bare) actions.week();
  else location.reload();
};

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 100);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && store && !$('app').hidden) reload();
});

// ---------- start

async function start() {
  loadId++; // drop anything still loading from the previous calendar
  if (bare) {
    openSettings();
    return;
  }
  const calendarId = tweekCalendar;
  const page = createPage({
    ask,
    calendar: calendarId,
    onTimes,
    onWeek: (tasks, days) => { if (calendarId === state.calendarId) showWeek(tasks, days); },
  });
  store = createStore({
    page,
    storage,
    onChange() {
      state.live = new Map(); // read before the edit
      showCached();
    },
  });
  state.calendarId = calendarId;
  $('app').hidden = false;
  await reload();
}

start();
