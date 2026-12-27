// Dates are 'YYYY-MM-DD' strings and months 'YYYY-MM' strings, so time zones
// and daylight saving cannot shift a task to another day.

const pad = (n) => String(n).padStart(2, '0');
const utc = (date) => new Date(`${date}T00:00:00Z`);

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const monthOf = (date) => date.slice(0, 7);

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export function addDays(date, n) {
  const day = utc(date);
  day.setUTCDate(day.getUTCDate() + n);
  return day.toISOString().slice(0, 10);
}

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthDays(month) {
  return Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${pad(i + 1)}`);
}

export function yearMonths(year) {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`);
}

/** Empty cells before day 1. weekStart: 0 Sunday, 1 Monday, 6 Saturday. */
export function leadingBlanks(month, weekStart) {
  return (utc(`${month}-01`).getUTCDay() - weekStart + 7) % 7;
}

/** Group months into [from, to] windows of at most 3 neighbouring months (92 days). */
export function fetchWindows(months) {
  const runs = [];
  for (const month of [...months].sort()) {
    const run = runs.at(-1);
    if (run && run.length < 3 && addMonths(run.at(-1), 1) === month) run.push(month);
    else runs.push([month]);
  }
  return runs.map((run) => ({
    months: run,
    from: `${run[0]}-01`,
    to: `${run.at(-1)}-${daysInMonth(run.at(-1))}`,
  }));
}

export function format(date, options) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(utc(date));
}

export function weekdayNames(weekStart) {
  // 2023-01-01 was a Sunday.
  return Array.from({ length: 7 }, (_, i) =>
    format(`2023-01-0${1 + ((weekStart + i) % 7)}`, { weekday: 'short' }));
}
