import { fetchWindows, monthOf } from './dates.js';
import { canMove, slim } from './tasks.js';

const FULL_AGE = 7 * 24 * 60 * 60_000;

const cacheKey = (calendarId, month) => `tasks:${calendarId}:${month}`;
const orderKey = (calendarId, month) => `order:${calendarId}:${month}`;

/** Arranged tasks first, in their saved order, then the rest as they were read. */
function arranged(tasks, order = {}) {
  const place = (task) => {
    const index = order[task.date]?.indexOf(task.id) ?? -1;
    return index < 0 ? Infinity : index;
  };
  return tasks.map((task) => [place(task), task])
    .sort(([a], [b]) => (a === b ? 0 : a - b))
    .map(([, task]) => task);
}

/**
 * Per-month task cache with optimistic edits.
 * page: reads and changes tasks in Tweek; see page.js.
 * storage: chrome.storage.local or anything with the same promise get/set.
 * onChange: called after an edit changes cached tasks.
 */
export function createStore({ page, storage, onChange = () => {}, now = Date.now }) {
  let queue = Promise.resolve(); // cache changes run one at a time
  let edits = 0; // edits ever started
  const running = new Set(); // edits still waiting for Tweek

  function locked(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }

  async function read(calendarId, months) {
    const keys = months.map((m) => cacheKey(calendarId, m));
    const found = await storage.get(keys);
    return months.map((month, i) => ({ month, ...(found[keys[i]] ?? { at: 0, tasks: null }) }));
  }

  /** Cached tasks for the months, and when the oldest was fetched (0: some missing). */
  async function load(calendarId, months) {
    const entries = await read(calendarId, months);
    const orders = await storage.get(months.map((m) => orderKey(calendarId, m)));
    return {
      tasks: entries.flatMap((e) => arranged(e.tasks ?? [], orders[orderKey(calendarId, e.month)])),
      at: Math.min(...entries.map((e) => e.at)),
    };
  }

  /**
   * Fetch months older than maxAge. Returns false if an edit made meanwhile meant the
   * result had to be dropped; sync again then.
   * recent: in its month, refetch only from this date on, to save time. Earlier
   * days are still refetched once a week.
   */
  async function sync(calendarId, months, maxAge, { recent } = {}) {
    await Promise.all(running);
    const stale = (await read(calendarId, months)).filter((e) => !e.tasks || now() - e.at >= maxAge);
    const partial = recent && stale.find((e) =>
      e.month === monthOf(recent) && e.tasks && now() - (e.fullAt ?? 0) < FULL_AGE);
    const windows = fetchWindows(stale.filter((e) => e !== partial).map((e) => e.month));
    if (partial) windows.push({ ...fetchWindows([partial.month])[0], from: recent });
    const editsBefore = edits;
    let kept = true;
    const results = await Promise.allSettled(windows.map(async (w) => {
      const tasks = await page.tasks(calendarId, w.from, w.to);
      await locked(async () => {
        if (edits !== editsBefore) { // fetched before an edit: would undo it on screen
          kept = false;
          return;
        }
        const at = now();
        const saved = await read(calendarId, w.months);
        await storage.set(Object.fromEntries(saved.map(({ month, fullAt, tasks: old }) => {
          const earlier = w.from > `${month}-01` ? old.filter((t) => t.date < w.from) : null;
          return [cacheKey(calendarId, month), {
            at,
            fullAt: earlier ? fullAt : at,
            tasks: [...(earlier ?? []), ...tasks.filter((t) => monthOf(t.date) === month).map(slim)],
          }];
        })));
        // Tasks arrive in Tweek's own order, so it replaces ours.
        await storage.set(Object.fromEntries(w.months.map((m) => [orderKey(calendarId, m), {}])));
      });
    }));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    return kept;
  }

  /** Swap a cached task: before null adds, after null removes. */
  function replace(before, after) {
    if (!before && !after) return null;
    return locked(async () => {
      const { calendarId } = before ?? after;
      const months = [...new Set([before, after].filter(Boolean).map((t) => monthOf(t.date)))];
      const changed = {};
      for (const { month, tasks, ...ages } of await read(calendarId, months)) {
        if (!tasks) continue;
        const next = [...tasks];
        const index = before ? next.findIndex((t) => t.id === before.id) : -1;
        const here = after && monthOf(after.date) === month;
        if (index >= 0) next.splice(index, 1, ...(here ? [after] : []));
        else if (here) next.push(after);
        changed[cacheKey(calendarId, month)] = { ...ages, tasks: next };
      }
      await storage.set(changed);
    });
  }

  async function edit(before, after, send) {
    edits++;
    let finish;
    const marker = new Promise((resolve) => { finish = resolve; });
    running.add(marker);
    try {
      await replace(before, after);
      onChange();
      try {
        const saved = await send();
        if (saved) await replace(after, saved);
      } catch (error) {
        await replace(after ?? null, before ?? null);
        throw error;
      }
    } finally {
      running.delete(marker);
      finish();
      onChange();
    }
  }

  /** Save the order of a day's tasks. */
  async function arrange(calendarId, date, ids) {
    await locked(async () => {
      const key = orderKey(calendarId, monthOf(date));
      const order = (await storage.get([key]))[key] ?? {};
      await storage.set({ [key]: { ...order, [date]: ids } });
    });
    onChange();
  }

  /** Put a task before another one (null: last) on the same or another day. */
  async function move(task, date, beforeId, ids) {
    await arrange(task.calendarId, date, ids);
    if (task.date !== date) checkMove(task);
    // One request for day and place, so that a quick next edit cannot come in between.
    return edit(task, { ...task, date }, async () => {
      const order = await page.place(task.id, task.date, date, beforeId);
      if (order) await arrange(task.calendarId, date, order);
    });
  }

  function checkMove(task) {
    if (!canMove(task)) throw new Error('Repeating tasks cannot be moved to another day here. Use Week.');
  }

  function checkSingle(task) {
    if (!canMove(task)) throw new Error('This task repeats. Change it in Week.');
  }

  function change(task, patch) {
    if (patch.date) checkMove(task);
    if (['highlight', 'time', 'note'].some((field) => field in patch)) checkSingle(task);
    const after = { ...task, ...patch };
    if (patch.note) after.note = patch.note.after.length > 0; // the cache only knows whether there is one
    return edit(task, after, async () => {
      const { saved, order } = await page.update(task, patch) ?? {};
      if (order) await arrange(task.calendarId, task.date, order);
      return saved && slim({ ...after, ...saved });
    });
  }

  const pending = () => ({ id: `pending-${crypto.randomUUID()}`, pending: true });

  return {
    load,
    details: page.details,
    sync,
    move,
    add(calendarId, date, text) {
      const task = { calendarId, date, text, done: false };
      return edit(null, { ...task, ...pending() },
        // Tweek's page may also change the text, for example to set a time.
        async () => ({ ...task, ...slim(await page.create(task)) }));
    },
    async addBelow(task, text) {
      const { calendarId, date } = task;
      const { tasks } = await load(calendarId, [monthOf(date)]);
      const order = tasks.filter((t) => t.date === date).map((t) => t.id);
      const added = { calendarId, date, text, done: false, ...pending() };
      order.splice(order.indexOf(task.id) + 1, 0, added.id);
      await arrange(calendarId, date, order);
      return edit(null, added, async () => {
        const saved = await page.below(task, text);
        if (saved.order) await arrange(calendarId, date, saved.order);
        return slim(saved.task);
      });
    },
    async copy(task, date) {
      checkSingle(task);
      return edit(null, { ...task, ...pending(), date }, async () => slim(await page.copy(task, date)));
    },
    /** Move to the list without dates, which the views do not show. */
    async someday(task) {
      checkSingle(task);
      return edit(task, null, async () => { await page.someday(task); });
    },
    update: async (task, patch) => change(task, patch),
    remove: (task) =>
      edit(task, null, async () => {
        await page.remove(task);
      }),
  };
}
