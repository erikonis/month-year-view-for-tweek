const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Reads and changes tasks through Tweek's own page.
 * calendar: id of the calendar open in Tweek; requests fail once another one is open.
 * ask(type, details, onWeek): sends a request to content.js.
 * onWeek(tasks, dates): called for each week as it is read.
 */
export function createPage({ ask, calendar, onWeek = () => {} }) {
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
    /** Returns the day's new order if Tweek may have changed it. */
    async update({ id, date }, patch) {
      const order = 'done' in patch && await write('done', { id, date, done: patch.done });
      if ('text' in patch) await write('rename', { id, date, text: patch.text });
      if ('date' in patch) await write('move', { id, date, to: patch.date });
      else if (order) return ids(order);
      return null;
    },
    remove: ({ id, date }) => write('delete', { id, date }),
    /** Put a task on a day, before another task or last. Returns the order Tweek gave the day. */
    place: async (id, date, to, beforeId) => ids(await write('place', { id, date, to, beforeId })),
  };
}
