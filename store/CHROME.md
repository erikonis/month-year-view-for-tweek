# Chrome Web Store

Package: `dist/chrome-<version>.zip`, built by `npm run pack`.
Dashboard: https://chrome.google.com/webstore/devconsole

## Before the first submission

- Register as a developer (one-time fee) and verify the contact email. The store shows
  that address on the extension's page, and the account's own email cannot be changed later.
- `PRIVACY.md` must open for someone who is not signed in to GitHub.

## Store listing

The icon comes from the package (`icons/128.png`, 96 px artwork with a clear border).
Description, pictures and note for the reviewer: [LISTING.md](LISTING.md).
**Category:** Workflow & Planning. **Language:** English.

## Privacy

- **Single purpose:** Shows the user's Tweek tasks by month and by year, and lets them change tasks there.
- **storage:** Keeps tasks and settings in the browser, so that a month opens at once.
- **Access to tweek.so:** Adds the tabs to tweek.so, reads the tasks shown there and makes the user's changes with the page's own controls.
- **Remote code:** No.
- **Data usage:** tick "Website content" (task text and notes). Tick the three certifications.
- **Privacy policy:** https://github.com/erikonis/month-year-view-for-tweek/blob/main/PRIVACY.md

## Distribution

Free, all regions. First **Unlisted**: install it from the store and try it, then switch
to **Public**.

## New version

**Package** → **Upload new package**, update the description and pictures if they
changed, then **Submit for review**. Chrome has no field for release notes.
