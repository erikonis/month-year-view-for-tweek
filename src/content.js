// Adds Week, Month, Year and settings buttons to Tweek and opens our own page over
// it. Week is Tweek itself. Tweek's own toolbar (account, previous, next) stays
// visible and in use; while our view is open its arrows move by month or year.
// Tasks are read and changed by reader.js, only while the view is open.
(() => {
  const NOT_THE_PLANNER = /^\/(calendar|docs|signin|oauth|desktop)(\/|$)/;
  const origin = new URL(chrome.runtime.getURL('')).origin;

  const host = document.createElement('div');
  host.id = 'month-year-view';
  const root = host.attachShadow({ mode: 'closed' });
  // Same size and place as .tabs in view.css, so the tabs stay still when views change.
  root.innerHTML = `
    <style>
      :host { all: initial; --page: var(--primary-background, light-dark(#fff, #000)); --text: var(--primary-text, light-dark(#000, #fff));
        --paper: light-dark(var(--page), color-mix(in srgb, var(--text) 11%, var(--page)));
        --hover: color-mix(in srgb, var(--text) 10%, var(--page)); --edge: color-mix(in srgb, var(--text) 13%, transparent); }
      nav { position: fixed; z-index: 10; left: 50%; bottom: 20px; transform: translateX(-50%);
        display: flex; gap: 2px; padding: 4px; border-radius: 99px; background: var(--paper);
        box-shadow: 0 0 0 1px var(--edge), 0 6px 20px rgb(0 0 0 / .14); }
      button { all: unset; box-sizing: border-box; width: 72px; height: 36px; border-radius: 99px; cursor: pointer;
        text-align: center; font: 600 14px/36px system-ui, sans-serif; color: var(--text); }
      button:hover { background: var(--hover); }
      button[aria-current] { background: var(--text); color: var(--paper); }
      button:focus-visible { outline: 2px solid var(--primary-accent, #5167f4); outline-offset: 1px; }
      .gear { width: 36px; }
      .gear svg { display: block; margin: 9px; }
      iframe { position: fixed; inset: 0; z-index: 11; width: 100%; height: 100%; border: 0; background: none; }
      @media print { nav { display: none; } }
    </style>
    <nav aria-label="View">
      <button type="button" aria-current="page">Week</button>
      <button type="button" data-view="month">Month</button>
      <button type="button" data-view="year">Year</button>
      <button type="button" data-view="settings" class="gear" aria-label="Month and year view settings" title="Month and year view settings"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg></button>
    </nav>`;
  const nav = root.querySelector('nav');
  const tracker = createTracker();
  const reader = createReader(tracker);
  let frame = null;
  let opener = null;
  let restore = () => {};

  const send = (message) => frame?.contentWindow.postMessage(message, origin);
  const toolbar = () => document.querySelector('#root [class*="_toolbar_"]');

  /** Tweek's appearance settings (theme, dark mode, text size, first day) and open calendar. */
  function look() {
    const html = document.documentElement;
    const css = getComputedStyle(html);
    const color = (name) => css.getPropertyValue(name).trim();
    const first = document.querySelector('[data-rfd-droppable-id^="todos:2"]')?.getAttribute('data-rfd-droppable-id').slice(6);
    return {
      dark: html.classList.contains('_dark') || (!html.classList.contains('_light') && matchMedia('(prefers-color-scheme: dark)').matches),
      paper: color('--primary-background'),
      text: color('--primary-text'),
      accent: color('--primary-accent'),
      compact: Boolean(document.querySelector('[data-calendar-size=compact]')),
      weekStart: first ? new Date(`${first}T00:00:00Z`).getUTCDay() : undefined,
      calendar: tracker.calendar(),
    };
  }

  /** Follow the settings, also when they change while our view is open. */
  let shown = '';
  function follow() {
    if (!host.isConnected) return;
    const now = look();
    host.style.colorScheme = now.dark ? 'dark' : 'light';
    // A frame is only see-through if its color scheme matches the page inside it.
    if (frame) frame.style.colorScheme = host.style.colorScheme;
    const text = JSON.stringify(now);
    if (frame && text !== shown) send({ type: 'look', look: now });
    shown = text;
  }
  setInterval(follow, 500);

  // Our page is see-through where Tweek's toolbar is, and lets the mouse pass only while
  // it is there. Cutting a hole with clip-path instead would make Chrome ask Tweek's page
  // about every mouse move, so our page would hang whenever Tweek is busy.
  function hole() {
    const box = toolbar()?.getBoundingClientRect();
    const usable = box && box.width > 0 && box.top >= 0 && box.bottom < 200;
    return usable ? [box.left - 6, box.top - 6, box.right + 6, box.bottom + 6].map(Math.round) : null;
  }
  let told = '';
  function fit() {
    if (!frame) return;
    const box = hole();
    if (JSON.stringify(box) === told) return;
    told = JSON.stringify(box);
    send({ type: 'toolbar', box });
  }
  function letThrough(on) {
    if (frame) frame.style.pointerEvents = on ? 'none' : '';
  }
  window.addEventListener('mousemove', ({ clientX: x, clientY: y }) => {
    if (!frame?.style.pointerEvents) return;
    const [l, t, r, b] = hole() ?? [0, 0, 0, 0];
    if (x < l || x >= r || y < t || y >= b) letThrough(false);
  }, true);
  setInterval(fit, 200);
  window.addEventListener('resize', fit);

  function open(view) {
    told = JSON.stringify(view === 'settings' ? null : hole());
    frame = document.createElement('iframe');
    frame.title = 'Month and year view';
    // In the address, so the first paint already has the right colors.
    shown = JSON.stringify(look());
    frame.src = chrome.runtime.getURL(`src/view.html?look=${encodeURIComponent(shown)}&hole=${told}#${view}`);
    frame.addEventListener('load', () => {
      told = '';
      shown = '';
      follow();
      fit();
      frame?.focus();
    });
    if (view !== 'settings') {
      // Keep the toolbar in place, and Tweek's page below ours but its menus above.
      const page = document.getElementById('root');
      const html = document.documentElement;
      const { scrollX, scrollY } = window;
      const before = [html.style.overflow, page?.style.isolation];
      window.scrollTo(0, 0);
      html.style.overflow = 'hidden';
      if (page) page.style.isolation = 'isolate';
      restore = () => {
        html.style.overflow = before[0];
        if (page) page.style.isolation = before[1];
        window.scrollTo(scrollX, scrollY);
        restore = () => {};
      };
    }
    frame.style.colorScheme = look().dark ? 'dark' : 'light';
    root.append(frame);
    fit();
  }

  function close() {
    reader.cancel();
    frame?.remove();
    frame = null;
    restore();
    opener?.focus();
  }

  nav.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (!button || !event.isTrusted || frame) return;
    opener = button;
    open(button.dataset.view);
  });

  // Tweek takes focus when we use its controls. Give it back at once, or what the person
  // types meanwhile would end up in Tweek's fields.
  let keeping = 0;
  let writing = 0;
  document.addEventListener('focusin', ({ target }) => {
    if (keeping && frame && target !== host) frame.focus();
  }, true);
  // Dragging, the time field and adding below need the focus. Then pass on
  // what is typed; the changes themselves use untrusted events, which go through.
  for (const type of ['keydown', 'keypress', 'keyup', 'beforeinput']) {
    window.addEventListener(type, (event) => {
      if (!writing || !frame || !event.isTrusted || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type === 'keydown' && [...event.key].length === 1) send({ type: 'typed', text: event.key });
    }, true);
  }
  async function keepFocus(action, work) {
    const keep = ['place', 'time', 'below'].includes(action) ? 0 : 1;
    writing++;
    keeping += keep;
    try {
      return await work();
    } finally {
      writing--;
      keeping -= keep;
      frame?.focus();
    }
  }

  window.addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== origin) return;
    const request = event.data ?? {};
    const view = event.source;
    const reply = (message) => view.postMessage({ id: request.id, ...message }, origin);
    const answer = (work) => work.then((result) => reply({ result }), (error) => reply({ error: error.message }));
    if (request.type === 'close') close();
    if (request.type === 'cancel') reader.cancel();
    if (request.type === 'through') letThrough(Boolean(request.on));
    if (request.type === 'press') press(Number(request.x), Number(request.y));
    if (request.type === 'read') answer(reader.read(request.details, (week) => reply({ week })));
    if (request.type === 'write') answer(reader.write(request.details, keepFocus));
  });

  /** -1 or 1 for Tweek's Previous and Next buttons, else 0. */
  function arrow(target) {
    const label = target?.closest?.('[class*="_toolbar_"] button')?.getAttribute('aria-label');
    return PREVIOUS.includes(label) ? -1 : NEXT.includes(label) ? 1 : 0;
  }

  /** A tap, or a click so quick that our page still caught it. */
  function press(x, y) {
    letThrough(true);
    const target = document.elementFromPoint(x, y)?.closest('[class*="_toolbar_"] button');
    if (arrow(target)) send({ type: 'step', by: arrow(target) });
    else target?.click();
  }

  // While our view is open, Tweek's arrows move our view instead of the week behind it.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    window.addEventListener(type, (event) => {
      if (!frame || !event.isTrusted) return;
      const by = arrow(event.target);
      if (!by) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type === 'click') {
        send({ type: 'step', by });
        frame.focus();
      }
    }, true);
  }

  // Moving between weeks changes nothing, so the toolbar and arrow keys do not count.
  let reported = 0;
  function used(event) {
    if (!event.isTrusted || event.target === host || Date.now() - reported < 2000) return;
    if (event.target.closest?.('[class*="_toolbar_"]')) return;
    // With our view open, a click can only be in Tweek's menus, such as switching calendars.
    if (frame && event.type === 'pointerup') return;
    if (/^(Arrow|Escape|Tab|Shift|Control|Alt|Meta)/.test(event.key ?? '')) return;
    reported = Date.now();
    // Fails only in tabs left open while the extension updates.
    if (chrome.runtime?.id) chrome.runtime.sendMessage('used-tweek').catch(() => {});
  }
  for (const type of ['pointerup', 'keydown', 'input', 'drop']) {
    window.addEventListener(type, used, { capture: true, passive: true });
  }

  function place() {
    if (NOT_THE_PLANNER.test(location.pathname)) {
      close();
      host.remove();
    } else if (!host.isConnected) {
      // Right after Tweek's page, so its menus and dialogs, which come later, stay on top.
      const page = document.getElementById('root');
      if (page) page.after(host);
      else document.body.append(host);
    }
  }
  place();
  follow();
  // Tweek changes pages without reloading.
  window.navigation?.addEventListener('navigatesuccess', place);
})();
