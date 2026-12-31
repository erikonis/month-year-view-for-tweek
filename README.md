# Month & Year View for Tweek (unofficial)

A browser extension for Chrome and Firefox that shows your
[Tweek](https://tweek.so) tasks by month and by year. Independent project, not
affiliated with or endorsed by Tweek.

![Month view](store/1-month.png)

- **Week:** Tweek itself, unchanged.
- **Month:** add, edit, complete, delete, reorder and drag tasks between days. Set
  their time, colour and note. Right-click a task to add one below it, or to move,
  copy or delete it.
- **Year:** twelve small months, darker on busier days. Hover to see a day's
  tasks, click to open its month.
- No key, no extra account, no server and no tracking. See [PRIVACY.md](PRIVACY.md).

![Year view](store/2-year.png)

## How it works

The extension flips through the weeks in Tweek, behind its own view, and copies the
tasks it sees. When you change a task, it presses Tweek's own buttons for you.

Tasks can be missing or out of date, a change can fail, and the extension can stop
working when Tweek changes its page.

## Install

**Firefox:** [from Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/month-year-view-for-tweek/).
**Chrome:** not in the store yet, install it from source.

## Install from source

Run `npm run pack` (needs Node 22 and `zip`), then:

- **Chrome 123 or later:** open `chrome://extensions`, turn on **Developer mode**,
  choose **Load unpacked** and select `dist/chrome`.
- **Firefox 147 or later:** open `about:debugging#/runtime/this-firefox`, choose
  **Load Temporary Add-on…** and select `dist/firefox/manifest.json`. Firefox
  removes it when it closes.

Open [tweek.so](https://tweek.so) and use the **Week / Month / Year** tabs at the
bottom of the page.

## Shortcuts

`W` or `Esc` week, `M` month, `Y` year, `←` `→` previous and next, `T` today,
`R` refresh. `Alt+↑` `Alt+↓` moves the focused task up or down. Click an empty line
to add a task. The menu key or `Shift+F10` opens the menu of the focused task.

## Limits

- Repeating tasks can be completed and reordered, but not changed otherwise.
  Subtasks, repeats, reminders, attachments and someday lists stay in Week.
- The colours are those Tweek offers you. The time field follows your browser's 12 or
  24 hour style, the month follows Tweek's.
- Tasks are saved in the browser, so an opened month appears at once. A month is
  read again after 30 minutes or after you use Tweek's own page, a year after 7
  days. In the first seconds after Tweek opens, tasks can be missing; use
  **Refresh** in the settings.

## Contribute

Plain JavaScript, no libraries and no build step. [CONTRIBUTING.md](CONTRIBUTING.md)
says how to set up, test and send a change, [docs/design.md](docs/design.md) how it works.

## License

[MIT](LICENSE). The Inter font has its own, the SIL Open Font License (`src/fonts/OFL.txt`).
