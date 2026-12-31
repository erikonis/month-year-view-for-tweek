// Used both on Tweek's page and in the view, so it is a classic script: content
// scripts cannot be modules.
/* eslint-disable no-unused-vars */

// How the languages of Tweek and its users write AM and PM, without dots and spaces.
const HALF_LANGUAGES = ['en', 'en-CA', 'cs', 'da', 'de', 'es', 'fi', 'fr', 'hi', 'it', 'ja', 'ko', 'lt', 'nl', 'pl', 'pt', 'ru', 'sv', 'tr', 'uk', 'zh'];
const letters = (text) => text.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');
const [MORNING, EVENING] = [9, 21].map((hour) => new Set([hour < 12 ? 'a' : 'p', ...HALF_LANGUAGES.map((language) => letters(
  new Intl.DateTimeFormat(language, { hour: 'numeric', hourCycle: 'h12' }).formatToParts(new Date(2026, 0, 1, hour))
    .find((part) => part.type === 'dayPeriod')?.value ?? ''))]));

/** A time as Tweek shows it or a person types it ('9:05 PM', '21:05', '9 p.m.') as '21:05'; empty if it is none. */
function clock(time) {
  const [, before, hours, minutes = '00', after] = /^(\D*)(\d{1,2})(?:[:.](\d{2}))?(\D*)$/.exec(time?.trim() ?? '') ?? [];
  if (!hours) return '';
  const half = letters(before + after);
  const evening = EVENING.has(half);
  if (half && ((!evening && !MORNING.has(half)) || hours > 12)) return '';
  const hour = half ? (hours % 12) + (evening ? 12 : 0) : Number(hours);
  return hour < 24 && minutes < 60 ? `${String(hour).padStart(2, '0')}:${minutes}` : '';
}

// A note is a list of texts and [tag, children, link], with only the formatting that
// Tweek's editor has. It travels as such a list, never as HTML.
const NOTE_TAGS = ['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'strong', 'em', 's', 'a', 'br'];
const NOTE_ALIASES = { b: 'strong', i: 'em', del: 's', strike: 's', div: 'p' };
const NOTE_LINK = /^(https?:\/\/|mailto:)/i;

const isBlock = ([tag]) => ['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'blockquote', 'pre'].includes(tag);

/** Only blocks side by side: browsers put a new list inside the paragraph it was made from. */
function unnest(children) {
  const parts = [];
  let line = null;
  for (const item of children) {
    if (typeof item !== 'string' && isBlock(item)) {
      parts.push(item);
      line = null;
    } else if (line) line.push(item);
    else parts.push(['p', line = [item]]);
  }
  return parts;
}

/** The note inside an element. exact: false if it has something that would be lost. */
function noteOf(root) {
  let exact = true;
  const list = (node) => [...node.childNodes].flatMap((child) => {
    if (child.nodeType === 3) return child.data ? [child.data] : [];
    if (child.nodeType !== 1) return [];
    if (child.getAttribute('class') === 'ProseMirror-trailingBreak') return [];
    const tag = NOTE_ALIASES[child.localName] ?? child.localName;
    const link = tag === 'a' ? child.getAttribute('href') ?? '' : null;
    const known = NOTE_TAGS.includes(tag) && (link === null || NOTE_LINK.test(link));
    if (!known || (tag !== 'a' && child.attributes.length)) exact = false;
    let children = list(child);
    // An empty line in a page needs a break to be visible.
    if (children.length === 1 && children[0][0] === 'br' && tag !== 'br') children = [];
    if (!known) return children;
    if (tag === 'p' && children.some((item) => typeof item !== 'string' && isBlock(item))) return unnest(children);
    return [link === null ? [tag, children] : [tag, children, link]];
  });
  return { tree: list(root), exact };
}

/** Page elements for a note. */
function noteNodes(tree) {
  return tree.flatMap((item) => {
    if (typeof item === 'string') return [document.createTextNode(item)];
    const [tag, children, link] = item;
    if (!NOTE_TAGS.includes(tag)) return noteNodes(children);
    const node = document.createElement(tag);
    if (tag === 'a' && NOTE_LINK.test(link)) node.setAttribute('href', link);
    node.append(...noteNodes(children));
    return [node];
  });
}

const noteText = (tree) => tree.map((item) => (typeof item === 'string' ? item : noteText(item[1]))).join('');
