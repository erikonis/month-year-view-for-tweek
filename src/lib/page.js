const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Reads and changes tasks through Tweek's own page.
 * calendar: id of the calendar open in Tweek; requests fail once another one is open.
 * ask(type, details, onWeek): sends a request to content.js.
 * onWeek(tasks, dates): called for each week as it is read.
 * onTimes(times): the times Tweek offers, as it writes them; called when a time is set.
 */
export function createPage({ ask, calendar, onWeek = () => {}, onTimes = () => {} }) {
  const usable = (r) => typeof r?.id === 'string' && typeof r.text === 'string' && DATE.test(r.date);
  const toTask = (calendarId) => (r) => ({
    id: r.id,
    calendarId,
    date: r.date,
    text: r.text,
    done: Boolean(r.done),
    repeats: Boolean(r.repeats),
    time: r.time || null,
    highlight: r.highlight || null,
    note: r.note || null,
  });
  const write = (action, details) => ask('write', { calendar, action, ...details });
  const ids = (order) => (Array.isArray(order) ? order.filter((id) => typeof id === 'string') : null);

  return {
    async tasks(calendarId, from, to) {
      const inRange = (r) => usable(r) && r.date >= from && r.date <= to;
      const rows = await ask('read', { calendar, from, to }, (week) => {
        onWeek(week.rows.filter(usable).map(toTask(calendarId)), week.dates.filter((d) => DATE.test(d)));
      });
      return rows.filter(inRange).map(toTask(calendarId));
    },
    async create({ calendarId, date, text }) {
      return toTask(calendarId)(await write('add', { date, text }));
    },
    /** Add a task right below another one. Also returns the day's new order. */
    async below({ id, calendarId, date }, text) {
      const { row, order } = await write('below', { id, date, text });
      return { task: toTask(calendarId)(row), order: ids(order) };
    },
    copy: async ({ id, calendarId, date }, to) => toTask(calendarId)(await write('copy', { id, date, to })),
    someday: ({ id, date }) => write('someday', { id, date }),
    /** What the weeks do not show: the note, and the colours Tweek offers. */
    details: ({ id, date }) => write('details', { id, date }),
    /**
     * patch.note: { before, after }, see shared.js. Returns the fields as Tweek shows
     * them, and the day's new order if Tweek may have changed it.
     */
    async update({ id, date }, patch) {
      const saved = {};
      let order = null;
      if ('done' in patch) order = await write('done', { id, date, done: patch.done });
      if ('text' in patch) await write('rename', { id, date, text: patch.text });
      if ('highlight' in patch) saved.highlight = await write('color', { id, date, color: patch.highlight });
      if ('time' in patch) {
        const set = await write('time', { id, date, time: patch.time });
        saved.time = set.time;
        order = set.order;
        onTimes(set.times);
      }
      if ('note' in patch) saved.note = await write('note', { id, date, ...patch.note });
      if ('date' in patch) await write('move', { id, date, to: patch.date });
      return { saved, order: 'date' in patch ? null : ids(order) };
    },
    remove: ({ id, date }) => write('delete', { id, date }),
    /** Put a task on a day, before another task or last. Returns the order Tweek gave the day. */
    place: async (id, date, to, beforeId) => ids(await write('place', { id, date, to, beforeId })),
  };
}
