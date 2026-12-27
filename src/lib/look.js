// Tweek's appearance settings, as content.js reads them from its page.

export const DEFAULT_LOOK = { dark: null, paper: '', text: '', accent: '', compact: false, weekStart: 1 };

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Keep only values we understand, so a change in Tweek falls back to our defaults. */
export function cleanLook(value) {
  const color = (c) => (typeof c === 'string' && HEX.test(c.trim()) ? c.trim().toLowerCase() : '');
  const { dark, paper, text, accent, compact, weekStart } = value ?? {};
  const known = color(paper) && color(text);
  return {
    dark: typeof dark === 'boolean' ? dark : null,
    paper: known ? color(paper) : '',
    text: known ? color(text) : '',
    accent: color(accent),
    compact: compact === true,
    weekStart: Number.isInteger(weekStart) && weekStart >= 0 && weekStart <= 6 ? weekStart : 1,
  };
}

/** Black or white, whichever is easier to read on a color. */
export function readableOn(color) {
  const full = color.length === 4 ? color.replace(/[0-9a-f]/gi, '$&$&') : color;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#000' : '#fff';
}
