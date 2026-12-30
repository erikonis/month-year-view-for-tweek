// Tweek may apply these changes to the whole series, so repeating tasks stay put.
export const canMove = (task) => !task.pending && !task.repeats;

const FIELDS = ['id', 'calendarId', 'text', 'done', 'date', 'repeats', 'time', 'highlight', 'note'];

/** Keep only the fields the views use. */
export function slim(task) {
  return Object.fromEntries(FIELDS.filter((f) => task[f] != null).map((f) => [f, task[f]]));
}

/** Year shading, 0 to 4. */
export function level(count) {
  if (count >= 6) return 4;
  if (count >= 4) return 3;
  if (count >= 2) return 2;
  return count;
}

function readableOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#FFFFFF';
}

/** { background, text } for a task's highlight, or null for none. */
export function colorOf({ highlight }) {
  if (!/^#[0-9a-f]{6}$/i.test(highlight ?? '')) return null;
  return { background: highlight, text: readableOn(highlight) };
}
