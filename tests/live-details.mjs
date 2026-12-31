// Colour, time, note and the right-click menu on the real tweek.so. See live.mjs.
import assert from 'node:assert/strict';
import { context, day, frame, from, page, ready, shot, shows, step, task, today } from './live-setup.mjs';

const TEXT = 'Tap and edit';
const row = (text) => page.evaluate((t) => {
  const node = [...document.querySelectorAll('[data-rfd-draggable-id]')].find((r) => r.querySelector('[role=checkbox]').ariaLabel === t);
  return node && {
    title: node.querySelector('[class*="_title_"]').textContent,
    color: node.querySelector('[class*="_pill_"]').style.backgroundColor,
    note: Boolean(node.querySelector('[class*="_note_"]')),
  };
}, text);
const until = async (read, check) => {
  let last;
  for (let i = 0; i < 100; i++) {
    last = await read();
    if (check(last)) return last;
    await page.waitForTimeout(50);
  }
  assert.fail(JSON.stringify(last));
};
const all = () => frame.locator('.task:not(.pending)', { hasText: TEXT });
const open = async () => { await all().first().locator('button').click(); await frame.locator('#editor[open]').waitFor(); };
const save = () => frame.locator('#editor [value=save]').click();
const note = frame.locator('#note');
const noteReady = () => frame.locator('#note[contenteditable=true]:not([aria-busy=true])').waitFor();
const menu = async (...path) => {
  await all().first().locator('button').click({ button: 'right' });
  for (const name of path) await frame.locator('#menu button', { hasText: name }).click();
};
/** The note as Tweek has it. The view stays open over it. */
const inTweek = async () => {
  await page.evaluate((t) => [...document.querySelectorAll('[data-rfd-draggable-id]')].find((r) => r.querySelector('[role=checkbox]').ariaLabel === t).querySelector('[role=button]').click(), TEXT);
  await page.waitForSelector('.tiptap');
  const html = await page.evaluate(() => document.querySelector('.tiptap').innerHTML);
  return html;
};
const closeTweek = async () => {
  await page.evaluate(() => document.querySelector('[role=dialog] textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })));
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
};

await ready();
await step('colour: set, change, remove', async () => {
  await open();
  await frame.locator('#colors [data-color="#CD2C54"]').click({ timeout: 8000 });
  await shot('editor');
  await save();
  await until(() => row(TEXT), (r) => r.color === 'rgb(205, 44, 84)');
  await menu('Colour');
  await frame.locator('#menu [data-color="#FDEF5D"]').click();
  await until(() => row(TEXT), (r) => r.color === 'rgb(253, 239, 93)');
  await until(() => all().first().locator('.pill').evaluate((e) => e.style.backgroundColor), (c) => c === 'rgb(253, 239, 93)');
  await open();
  await frame.locator('#colors [data-color=""]').click();
  await save();
  await until(() => row(TEXT), (r) => r.color === '');
});
await step('time: set, change to an odd minute, remove', async () => {
  const time = frame.locator('#editor [name=time]');
  const shown = () => all().first().locator('.label').textContent();
  await open();
  await time.fill('09:30');
  await save();
  await until(() => row(TEXT), (r) => r.title === `9:30 AM ${TEXT}`);
  await until(shown, (t) => t === `9:30 AM ${TEXT}`);
  await open();
  assert.equal(await time.inputValue(), '9:30 AM');
  assert.equal(await frame.locator('#times option').nth(43).getAttribute('value'), '9:30 PM');
  await time.fill('25:00');
  await save();
  assert.equal(await time.evaluate((e) => e.validity.customError), true); // still open
  await time.fill('9:07 pm');
  await save();
  // Typed while the time is being set: it must reach the view, not Tweek.
  await task(from, 'Mark me').locator('button').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' typed 12', { delay: 40 });
  assert.equal(await frame.locator('#editor [name=text]').inputValue(), 'Mark me complete typed 12');
  await frame.locator('#editor [data-dismiss]').click();
  await until(shown, (t) => t === `9:07 PM ${TEXT}`);
  assert.equal((await row(TEXT)).title, `9:07 PM ${TEXT}`);
  await open();
  await frame.locator('#no-time').click();
  await save();
  await until(() => row(TEXT), (r) => r.title === TEXT);
  await until(shown, (t) => t === TEXT);
});
await step('time: Tweek may show it late, or write PM in another way', async () => {
  const time = frame.locator('#editor [name=time]');
  const set = async (text, shown) => {
    await open();
    await time.fill(text);
    await save();
    await until(() => all().first().locator('.label').textContent(), (t) => t === `${shown} ${TEXT}`.trim());
    await page.waitForTimeout(300);
    assert.equal(await frame.locator('#toast').isVisible(), false);
  };
  // Hold back what the time button shows.
  await page.evaluate(() => {
    const late = new WeakSet();
    window.holding = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const button = (target.nodeType === 1 ? target : target.parentElement)?.closest('[class*="_headerTimeButton_"]');
        if (!button || late.has(button)) continue;
        late.add(button);
        const cover = document.createElement('span');
        cover.textContent = '…';
        button.append(cover);
        setTimeout(() => { cover.remove(); setTimeout(() => late.delete(button), 50); }, 600);
      }
    });
    window.holding.observe(document, { subtree: true, childList: true, characterData: true });
  });
  await set('21:07', '9:07 PM');
  await page.evaluate(() => {
    window.holding.disconnect();
    const { get } = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, 'format');
    window.format = get;
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', { configurable: true, get() { const f = get.call(this); return (date) => f(date).replace(/\s?PM/, ' in the evening'); } });
  });
  await set('20:00', '8:00 in the evening');
  await page.evaluate(() => Object.defineProperty(Intl.DateTimeFormat.prototype, 'format', { configurable: true, get: window.format }));
  await set('', '');
});
await step('note: write, see the icon, read again', async () => {
  await open();
  await noteReady();
  await note.click();
  await page.keyboard.type('First line', { delay: 60 }); // while Tweek's window is being read
  await page.keyboard.press('Enter');
  await page.keyboard.type('plain ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('bold');
  await save();
  await until(() => row(TEXT), (r) => r.note);
  await all().first().locator('.icon.note').waitFor();
  await open();
  await until(() => note.innerHTML(), (h) => /First line.*plain.*<strong>bold<\/strong>/.test(h));
  await shot('note');
  await frame.locator('#editor [data-dismiss]').click();
  assert.match(await inTweek(), /^<p>First line<\/p><p>plain <strong>bold<\/strong><\/p>$/);
  await closeTweek();
});
await step('note: formatting made in Tweek survives an edit', async () => {
  const rich = '<p>One <strong>bold</strong> <em>it</em> <s>s</s> <a href="https://x.org">x</a></p><h2>Head</h2><ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul><ol><li><p>one</p></li></ol><blockquote><p>q</p></blockquote><pre><code>c  d</code></pre><p>line<br>two</p>';
  await inTweek();
  await page.evaluate((h) => { document.querySelector('.tiptap').innerHTML = h; }, rich);
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => document.querySelector('.tiptap').innerHTML);
  await closeTweek();
  await page.waitForTimeout(300);
  await open();
  await until(() => note.textContent(), (t) => t.includes('Head'));
  await noteReady();
  await note.locator('p').last().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' more');
  await save();
  await page.waitForTimeout(1500);
  assert.equal(await inTweek(), before.replace('two', 'two more'));
  await closeTweek();
  await page.waitForTimeout(300);
  await open(); // now add only blank lines, in the middle
  await until(() => note.textContent(), (t) => t.includes('Head'));
  await note.locator('p').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await save();
  await page.waitForTimeout(1500);
  assert.equal(await inTweek(), '<p><br class="ProseMirror-trailingBreak"></p>' + before.replace('two', 'two more'));
  await closeTweek();
  await page.waitForTimeout(300);
});
await step('note: a list button, then an emptied note', async () => {
  await open();
  await until(() => note.textContent(), (t) => t.includes('Head'));
  await note.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('item');
  await frame.locator('#format [data-command=insertUnorderedList]').click();
  await save();
  await page.waitForTimeout(1500);
  assert.match(await inTweek(), /^<ul><li>(<p>)?item/);
  await closeTweek();
  await page.waitForTimeout(300);
  await open();
  await until(() => note.textContent(), (t) => t === 'item');
  await note.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await save();
  await until(() => row(TEXT), (r) => !r.note);
  await all().first().locator('.icon.note').waitFor({ state: 'detached' });
});
await step('note changed in Tweek meanwhile: refused, nothing typed is lost', async () => {
  await open();
  await noteReady();
  await page.waitForTimeout(800);
  await inTweek();
  await page.evaluate(() => { document.querySelector('.tiptap').innerHTML = '<p>Theirs</p>'; });
  await page.waitForTimeout(200);
  await closeTweek();
  await page.waitForTimeout(300);
  await note.click();
  await page.keyboard.type('Mine');
  await save();
  await frame.locator('#toast', { hasText: 'changed in Tweek' }).waitFor();
  await until(() => note.textContent(), (t) => t === 'Mine');
  await frame.locator('#editor [data-dismiss]').click();
  assert.match(await inTweek(), /Theirs/);
  await closeTweek();
  await frame.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await page.waitForTimeout(300);
});
await step('menu: add below', async () => {
  await menu('Add below');
  await page.keyboard.type('Right below');
  await page.keyboard.press('Enter');
  await shows((w) => w[from][w[from].indexOf(TEXT) + 1] === 'Right below' || w[today]?.[w[today].indexOf(TEXT) + 1] === 'Right below');
  await until(() => frame.locator('.task .label').allTextContents(), (l) => l[l.indexOf(TEXT) + 1] === 'Right below');
});
await step('menu: by keyboard, with arrows and Esc', async () => {
  await all().first().locator('button').focus();
  await page.keyboard.press('Shift+F10');
  await frame.locator('#menu').waitFor();
  await page.keyboard.press('ArrowDown');
  assert.equal(await frame.evaluate(() => document.activeElement.textContent), 'Colour');
  await shot('menu');
  await page.keyboard.press('Escape');
  await frame.locator('#menu').waitFor({ state: 'hidden' });
  assert.equal(page.frames().length, 2); // Esc closed the menu, not the view
});
const date = async () => all().first().locator('xpath=ancestor::*[@data-date]').getAttribute('data-date');
const plus = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
await step('menu: copy to a chosen date in another month, with colour', async () => {
  const target = plus(today, 40);
  await menu('Copy', 'Choose date');
  await frame.locator('#menu input[type=date]').fill(target);
  await frame.locator('#menu button', { hasText: 'Copy' }).click();
  await page.waitForTimeout(3000);
  while (!(await day(target).count())) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200); }
  await ready();
  await task(target, TEXT).waitFor();
  // The copy lives in another month than today: its own calendars must start there.
  await menu('Copy', 'Choose date');
  await frame.locator('#menu input[type=date]').fill(plus(target, 35));
  await frame.locator('#menu button', { hasText: 'Copy' }).click();
  await page.waitForTimeout(3000);
  assert.equal(await frame.locator('#toast').textContent(), '');
  await page.keyboard.press('t');
  await ready();
});
await step('menu: next day, Someday, delete', async () => {
  const was = await date();
  await menu('Copy', 'Next day');
  await page.waitForTimeout(1500);
  await menu('Move', 'To Someday');
  await until(() => page.evaluate((t) => [...document.querySelectorAll('[data-rfd-droppable-id^="draft:"]')].some((d) => d.textContent.includes(t)), TEXT), Boolean);
  await until(() => day(was).locator('.task', { hasText: TEXT }).count(), (n) => n === 0);
  if (!await all().count()) await page.keyboard.press('ArrowRight');
  await ready();
  assert.equal(await date(), plus(was, 1));
  await menu('Move', 'Next day');
  await until(date, (d) => d === plus(was, 2));
  await menu('Delete', 'Delete for good?');
  await until(() => all().count(), (n) => n === 0);
});
await step('nothing left open in Tweek, no edit was refused', async () => {
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.querySelectorAll('[role=dialog]').length), 0);
  assert.equal(await frame.locator('#toast').textContent(), '');
});
await context.close();
