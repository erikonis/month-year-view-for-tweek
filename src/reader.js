// Works Tweek's own page: steps through weeks, copies tasks, and makes changes by
// pressing Tweek's own controls. Used only while the view is open.
// Loaded after tweek.js and before content.js, which calls createReader().

// eslint-disable-next-line no-unused-vars -- used by content.js
function createReader(tracker) {
  const CHANGED = "Tweek's page looks different from what this extension expects, so it stopped. Make sure Tweek shows its week view, then reload the page.";
  const FAILED = 'Tweek did not accept the change. Try it in Week.';

  let queue = Promise.resolve();
  let waiting = 0;
  let run = 0; // cancel() starts a new run; older reads stop
  let home = null; // first day Tweek showed before we moved it

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function until(check, message = FAILED, ms = 2500) {
    const end = performance.now() + ms;
    for (;;) {
      const value = check();
      if (value) return value;
      if (performance.now() > end) throw new Error(message);
      await sleep(8);
    }
  }

  let patience = 1200;
  tracker.onSwitch = () => {
    patience = 1200;
    run++; // what is being read belongs to the previous calendar
  };
  const { calendar } = tracker;

  function expect(id) {
    if (calendar() !== id) throw new Error('Tweek now shows another calendar.');
  }

  // ---------- weeks

  const days = () => [...document.querySelectorAll('[data-rfd-droppable-id^="todos:"]')]
    .map((node) => ({ node, date: node.getAttribute('data-rfd-droppable-id').slice(6) }))
    .filter(({ date }) => /^\d{4}-\d{2}-\d{2}$/.test(date));
  const first = () => days()[0]?.date;
  const rowsIn = (node) => [...node.querySelectorAll('[data-rfd-draggable-id]')];
  const idOf = (node) => node.getAttribute('data-rfd-draggable-id');

  async function step(labels) {
    const button = [...document.querySelectorAll('[class*="_toolbar_"] button')]
      .find((b) => labels.includes(b.getAttribute('aria-label')));
    const before = first();
    if (!button || !before) throw new Error(CHANGED);
    button.click();
    await until(() => first() && first() !== before, CHANGED);
    if ((first() > before) !== (labels === NEXT)) throw new Error(CHANGED);
  }

  async function goTo(date, check = () => {}) {
    home ??= first();
    for (let i = 0; i < 600; i++) {
      check();
      const shown = days();
      if (!shown.length) throw new Error(CHANGED);
      if (date < shown[0].date) await step(PREVIOUS);
      else if (date > shown.at(-1).date) await step(NEXT);
      else return;
    }
    throw new Error(CHANGED);
  }

  /**
   * Wait until the week is drawn. Tweek keeps the open calendar in memory, so this
   * takes a moment, except just after the calendar was opened and is still loading. Then
   * empty weeks get extra time, but only so much in total: most are truly empty.
   */
  async function settle() {
    // Right after a switch, the page can still show the previous calendar.
    if (tracker.openedAt) await sleep(Math.max(0, tracker.openedAt + 500 - performance.now()));
    const start = performance.now();
    const extra = start - tracker.openedAt < 10_000 ? Math.min(patience, 600) : 0;
    let last = start;
    const observer = new MutationObserver(() => { last = performance.now(); });
    observer.observe(document.getElementById('root') ?? document.body, { subtree: true, childList: true, characterData: true });
    const empty = () => !days().some(({ node }) => rowsIn(node).length);
    do {
      await sleep(8);
    } while (performance.now() - start < 3000
      && (performance.now() - last < 16 || (empty() && performance.now() - start < extra)));
    observer.disconnect();
    if (extra) patience -= performance.now() - start;
  }

  function hex(color) {
    const parts = color?.match(/^rgb\((\d+), (\d+), (\d+)\)$/)?.slice(1);
    return parts ? `#${parts.map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : null;
  }

  function copy(node, date) {
    const box = node.querySelector('[role=checkbox]');
    const title = node.querySelector('[class*="_title_"]')?.textContent.trim() ?? '';
    const text = box?.getAttribute('aria-label')?.trim() || title;
    if (!text) throw new Error(CHANGED);
    return {
      id: idOf(node),
      date,
      text,
      done: box?.getAttribute('aria-checked') === 'true',
      repeats: Boolean(node.querySelector('[class*="_repeat_"]')),
      time: title !== text && title.endsWith(text) ? title.slice(0, -text.length).trim() : '',
      highlight: hex(node.querySelector('[class*="_pill_"][style*="background"]')?.style.backgroundColor),
    };
  }

  async function read(mine, { calendar: id, from, to }, onWeek) {
    const check = () => {
      expect(id);
      if (mine !== run) throw new Error('Cancelled');
    };
    await goTo(from, check);
    const all = new Map();
    for (;;) {
      await settle();
      check();
      const shown = days();
      const rows = shown.flatMap(({ node, date }) => rowsIn(node).map((row) => copy(row, date)));
      for (const row of rows) all.set(row.id, row);
      onWeek({ rows, dates: shown.map((d) => d.date) });
      if (shown.at(-1).date >= to) return [...all.values()];
      await step(NEXT);
    }
  }

  // ---------- changes

  const dayNode = (date) => days().find((d) => d.date === date)?.node;
  const findRow = (id, date) => rowsIn(dayNode(date) ?? document.createElement('i')).find((r) => idOf(r) === id);

  async function locate(id, date) {
    await goTo(date);
    await settle();
    const row = findRow(id, date);
    if (!row) throw new Error('Tweek no longer shows this task on that day. Refresh to update.');
    return row;
  }

  function type(field, value) {
    // React ignores a plain assignment, so use the browser's own setter.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const CODES = { Enter: 13, Escape: 27, ' ': 32, ArrowUp: 38, ArrowDown: 40 };
  function press(target, key) {
    const init = { key, code: key === ' ' ? 'Space' : key, keyCode: CODES[key], which: CODES[key], bubbles: true, cancelable: true };
    target.dispatchEvent(new KeyboardEvent('keydown', init));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  const titleField = () => document.querySelector('[role=dialog] textarea[class*="_titleInput_"]:not([readonly])');

  async function openCard(row) {
    const { text } = copy(row, '');
    row.querySelector('[role=button]').click();
    const field = await until(titleField, CHANGED);
    if (field.value.trim() !== text) throw new Error(CHANGED);
    return field;
  }

  async function closeCard() {
    for (let i = 0; titleField() && i < 5; i++) {
      press(titleField(), 'Escape');
      await until(() => !titleField(), '', 400).catch(() => {});
    }
    if (titleField()) throw new Error(FAILED);
  }

  const single = (row) => {
    if (copy(row, '').repeats) throw new Error('This task repeats. Change it in Week.');
  };

  const actions = {
    async add({ date, text }) {
      await goTo(date);
      await settle();
      const field = [...dayNode(date).querySelectorAll('input[type=text]')].at(-1);
      if (!field) throw new Error('Tweek does not allow adding a task here.');
      const before = new Set(rowsIn(dayNode(date)).map(idOf));
      type(field, text);
      await sleep(20);
      press(field, 'Enter');
      const row = await until(() => dayNode(date) && rowsIn(dayNode(date)).find((r) => !before.has(idOf(r))));
      return copy(row, date);
    },
    async done({ id, date, done }) {
      const row = await locate(id, date);
      const state = () => findRow(id, date)?.querySelector('[role=checkbox]')?.getAttribute('aria-checked');
      if (state() !== String(done)) {
        row.querySelector('[role=checkbox]').click();
        await until(() => state() === String(done));
        await sleep(60);
        await settle();
      }
      return rowsIn(dayNode(date)).map(idOf); // Tweek may keep completed tasks last
    },
    async rename({ id, date, text }) {
      const row = await locate(id, date);
      single(row);
      type(await openCard(row), text);
      await sleep(30);
      await closeCard();
      await until(() => findRow(id, date)?.textContent.includes(text));
    },
    async move({ id, date, to }) {
      const row = await locate(id, date);
      single(row);
      const card = (await openCard(row)).closest('[role=dialog]');
      card.querySelector('[class*="_dateControl_"]').click();
      const stepper = await until(() => document.querySelector('[class*="_calendar_"] [class*="_stepper_"]'), CHANGED);
      const [y1, m1] = date.split('-').map(Number);
      const [y2, m2, d2] = to.split('-').map(Number);
      const months = (y2 - y1) * 12 + m2 - m1;
      const title = () => stepper.querySelector('[class*="_stepperTitle_"]').textContent;
      for (let i = 0; i < Math.abs(months); i++) {
        const shown = title();
        const buttons = stepper.querySelectorAll('button');
        buttons[months > 0 ? buttons.length - 1 : 0].click();
        await until(() => title() !== shown, CHANGED);
      }
      const cells = [...stepper.parentElement.querySelectorAll('button[class*="_calendarDate"]:not([class*="_outsideMonth_"])')];
      if (cells.length !== new Date(y2, m2, 0).getDate()) throw new Error(CHANGED);
      cells[d2 - 1].click();
      await sleep(60);
      await closeCard();
      await goTo(to);
      await until(() => findRow(id, to));
    },
    async delete({ id, date }) {
      const row = await locate(id, date);
      single(row);
      const handle = row.querySelector('[role=button]');
      const box = handle.getBoundingClientRect();
      handle.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: box.x + 8, clientY: box.y + 8 }));
      (await until(() => document.querySelector('[class*="_rowMenu_"] button[class*="_danger_"]'), CHANGED)).click();
      let confirmed = false;
      await until(() => {
        const button = document.querySelector('[class*="_popup_"] button[class*="_danger_"]');
        if (button && !confirmed) {
          confirmed = true;
          button.click();
        }
        return !findRow(id, date);
      });
    },
    /** Reorder with Tweek's own keyboard dragging: Space, arrows, Space. Returns the day's order. */
    async place({ id, date: old, to: date, beforeId }) {
      if (old !== date) await actions.move({ id, date: old, to: date });
      const row = await locate(id, date);
      const ids = () => rowsIn(dayNode(date)).map(idOf);
      const from = ids().indexOf(id);
      const others = ids().filter((other) => other !== id);
      const at = beforeId ? others.indexOf(beforeId) : -1;
      const target = at < 0 ? others.length : at;
      if (from === target) return ids();
      const handle = row.querySelector('[role=button]');
      handle.focus({ preventScroll: true });
      press(handle, ' ');
      // Tweek redraws the row while it is dragged, so the other keys go to the page.
      await sleep(100);
      for (let i = 0; i < Math.abs(target - from); i++) {
        press(document.body, target > from ? 'ArrowDown' : 'ArrowUp');
        await sleep(60);
      }
      press(document.body, ' ');
      // Tweek may put the task elsewhere: a calendar can keep completed tasks last or
      // timed tasks first. That is not a failure, so report the order it chose.
      await until(() => ids().indexOf(id) === target, '', 1000)
        .catch(() => press(document.body, 'Escape')); // never leave a drag open
      await settle();
      return ids();
    },
  };

  /** Hide Tweek's dialogs while we use them, and never leave one open. */
  async function change(request) {
    const style = document.createElement('style');
    style.textContent = '#root ~ :not(#month-year-view) { opacity: 0 !important; }';
    document.head.append(style);
    try {
      expect(request.calendar);
      return await actions[request.action](request);
    } finally {
      for (let i = 0; i < 4 && document.querySelector('[role=dialog], [class*="_popup_"]'); i++) {
        press(document.querySelector('[role=dialog], [class*="_popup_"]'), 'Escape');
        await sleep(120);
      }
      style.remove();
    }
  }

  function enqueue(work) {
    waiting++;
    const result = queue.then(work);
    queue = result.catch(() => {}).then(async () => {
      // Put Tweek back on the week the person left it on.
      if (--waiting || !home) return;
      const date = home;
      home = null;
      await goTo(date);
      home = null;
    }).catch(() => {});
    return result;
  }

  return {
    cancel() { run++; },
    read(request, onWeek) {
      calendar(); // notice a switch before remembering the run
      const mine = run;
      return enqueue(() => read(mine, request, onWeek));
    },
    write: (request) => enqueue(() => change(request)),
  };
}
