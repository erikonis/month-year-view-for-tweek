# Contributing

Bug reports, ideas and pull requests are welcome. For anything larger than a small
fix, open an issue first, so that nobody does work that cannot be merged.
Issues labelled **paid Tweek plan** can only be built and tested with such an account.

## Set up

Needs Node 22 and `zip`.

    npm install
    npx playwright-core install chromium
    npm run pack

Load the extension as described in the [README](README.md#install-from-source).
In Chrome you can also load the repository folder itself; press reload on
`chrome://extensions` after a change. Firefox needs `npm run pack` each time.

You need no Tweek account: tweek.so shows demo tasks when you are logged out.
[docs/design.md](docs/design.md) explains how the parts work together.

## Test

| Command | What it does |
|---|---|
| `npm test` | Rules for dates, tasks and notes |
| `npm run e2e` | The extension in Chromium on a fake Tweek |
| `npm run live` | Every change on the demo tasks of the real tweek.so, logged out |

The first two also run on each pull request. Run `npm run live` when you change
`src/reader.js`, `src/content.js` or `src/tweek.js`. There is no automatic test for
Firefox, so try your change there by hand.

`DIST=dist/chrome` tests the package, `SHOTS=folder` saves screenshots, and
`PLAYWRIGHT_CORE` and `CHROMIUM` choose another Playwright or browser.

## Rules

- Plain JavaScript that runs as it is: no build step and no libraries in the extension.
- No server, tracking or new permission. Update `PRIVACY.md` if other data is read or
  stored.
- Features of Tweek's paid plan work only for people who have that plan.
- Every change is checked in Tweek afterwards, and undone and explained if it failed.
- Never put text from Tweek into the page as HTML.
- Find Tweek's controls without depending on the language. Where a label is needed,
  add it for all languages in `src/tweek.js`.
- Add a test that fails without your change.
- If people will notice the change, add a line to `CHANGELOG.md`, under the next version.
- Use invented tasks in tests and screenshots, never your own.

## Release (maintainer)

1. Raise `version` in `manifest.json` and `package.json`, check its part of
   `CHANGELOG.md`, and merge into `main`.
2. `npm run pack && npm run live`
3. If the look changed: `npm run pictures`, then check the files in `store/`.
4. Upload the zips from `dist/` as described in [store/FIREFOX.md](store/FIREFOX.md)
   and [store/CHROME.md](store/CHROME.md).
