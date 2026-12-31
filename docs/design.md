# Design

| File | Job |
|---|---|
| `src/content.js` | Tabs and settings icon on tweek.so; opens the view in an iframe; reads Tweek's appearance; notes when Tweek's page is used |
| `src/tweek.js` | Tweek's button labels and which calendar is open |
| `src/shared.js` | Times and notes, used on Tweek's page and in the view |
| `src/reader.js` | Reads and changes tasks through Tweek's page |
| `src/background.js` | Toolbar icon opens Tweek; locks storage to extension pages |
| `src/view.html`, `view.css`, `view.js` | The interface |
| `src/lib/page.js` | Sends reads and changes to `reader.js` |
| `src/lib/store.js` | Per-month cache, syncing, optimistic edits |
| `src/lib/tasks.js`, `dates.js`, `look.js`, `motion.js` | Task rules, dates, appearance settings, movements |

## View

The view is an extension page in an iframe over Tweek, in a closed shadow root.
Tweek's toolbar stays in use: the view is see-through there and lets the mouse pass
while it is over the toolbar. The iframe has no clip-path: Chrome would then ask
Tweek's page about every mouse move, and the view would hang while Tweek is busy.
Clicks on Tweek's arrows are caught and move the view.

Appearance comes from `<html>` in Tweek: the `_dark` class and the
`--primary-background`, `--primary-text` and `--primary-accent` variables. Unknown
values fall back to Tweek's defaults.

## Reading and changing tasks

Nothing on the page is touched before the person opens Month or Year.

- `reader.js` presses Tweek's Next and Previous buttons and copies the rows. Tweek
  marks days with ISO dates and rows with task ids. Buttons are matched by exact
  label in Tweek's 16 languages.
- Changes use the add field, checkbox, task dialog, date picker, row menu, and
  keyboard dragging for order. Each change is checked on the page afterwards; if it
  did not happen, it is rolled back and explained. Order is the exception: Tweek can
  keep completed tasks last or timed tasks first, so the view takes over its order.
- Reads and changes run one at a time. Tweek returns to the week it was on when the
  queue is empty, also when the view closes midway.
- Repeating tasks are not renamed, moved, deleted or given a time, colour or note:
  Tweek may apply that to the whole series.
- The row menu's entries are found by their place, since names depend on the language.
- The week shows only that a task has a note. Its text is read from Tweek's task window
  when the task is opened here, and travels as a list of texts and tags, never as HTML.
  A note with anything the view does not know is read-only. Saving stops if the note
  changed in Tweek meanwhile; the typed text is handed back.
- Tweek's note editor takes over changes made to its page, but can take one for a
  Backspace or Enter. So each write is compared with the result and repeated, and the
  old note is put back if it never fits.
- Tweek's fields take the focus when they are used. `content.js` gives it back at once,
  or, where Tweek needs it, passes on what is typed.
- Times are written in the style of Tweek's settings and language. `clock` in `shared.js`
  reads them; the choices in the time field are copied from Tweek's own list when a time is set.
- Anything unexpected stops with an error; saved tasks stay.
- A week is read once the page has been still for 16 ms. In the first 10 seconds
  after Tweek opens, empty weeks get up to 600 ms, 1.2 s in total.

## Calendars

The view follows the calendar open in Tweek, whose id is in `tweek-last-calendar-id`
in localStorage. All tabs share that value, so changes made by another tab are
ignored. One gap: if another tab opens calendar B and then this tab does too, this
tab still counts as A until it reloads. Tasks are cached per calendar and month, and a
read or change stops if Tweek switches calendar meanwhile.
