// Tweek's own movements: 200 ms for rows that change place and for the line through a
// completed task, and a 32 px slide between periods (120 ms out, 180 ms in).
// The view is rebuilt on every change, so running movements are picked up again.

const MOVE = { duration: 200, easing: 'ease' };
const SHIFT = 32;
const LEAVE = 120;
const ENTER = 180;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createMotion(view) {
  const struck = new Map(); // task id -> when it was completed on screen
  let shown = {}; // { view, period } on screen
  let slide = null; // { old, by, at }

  const rows = () => [...view.querySelectorAll('.task')];
  const key = (row) => `${row.closest('[data-date]').dataset.date} ${row.dataset.id}`;

  function playSlide(now) {
    const age = now - slide.at;
    const content = view.firstElementChild;
    if (age >= LEAVE + ENTER || !content) {
      slide = null;
      return;
    }
    content.animate(
      { opacity: [0, 1], transform: [`translateX(${slide.by * SHIFT}px)`, 'none'] },
      { duration: ENTER, delay: LEAVE, easing: 'ease', fill: 'backwards' },
    ).currentTime = age;
    if (age >= LEAVE) return;
    const { old } = slide;
    view.append(old);
    const leaving = old.animate(
      { opacity: [1, 0], transform: ['none', `translateX(${-slide.by * SHIFT}px)`] },
      { duration: LEAVE, easing: 'ease', fill: 'forwards' },
    );
    leaving.currentTime = age;
    leaving.onfinish = () => old.remove();
  }

  /** Replace the content of the view, moving what changed place. */
  return function show(next, nodes) {
    const now = performance.now();
    const same = next.view === shown.view && next.period === shown.period;
    const before = new Map(same && !still() ? rows().map((row) =>
      [key(row), { top: row.getBoundingClientRect().top, done: row.classList.contains('done') }]) : []);
    if (still()) slide = null;
    else if (!same && next.view === shown.view) {
      const old = view.firstElementChild;
      const box = [old.offsetTop, old.offsetLeft, old.offsetWidth, old.offsetHeight].map((n) => `${n}px`);
      [old.style.top, old.style.left, old.style.width, old.style.height] = box;
      old.classList.add('leaving');
      old.inert = true;
      slide = { old, by: next.period > shown.period ? 1 : -1, at: now };
    } else if (!same) slide = null;
    shown = next;

    const scroll = view.scrollTop;
    view.replaceChildren(...nodes);
    view.scrollTop = scroll;
    if (slide) playSlide(now);

    const places = before.size ? rows().map((row) => [row, before.get(key(row)), row.getBoundingClientRect().top]) : [];
    for (const [row, was, top] of places) {
      const done = row.classList.contains('done');
      if (was && done && !was.done) struck.set(row.dataset.id, now);
      if (was && Math.abs(was.top - top) > 0.5) row.animate({ transform: [`translateY(${was.top - top}px)`, 'none'] }, MOVE);
    }
    for (const [id, at] of struck) {
      const label = view.querySelector(`.done[data-id="${CSS.escape(id)}"] .label`);
      if (now - at > MOVE.duration || !label) struck.delete(id);
      else label.animate({ transform: ['scaleX(0)', 'scaleX(1)'] }, { ...MOVE, pseudoElement: '::after' }).currentTime = now - at;
    }
  };
}
