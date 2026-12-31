# Firefox Add-ons

Package: `dist/firefox-<version>.zip`, built by `npm run pack`.
Public page: https://addons.mozilla.org/en-US/firefox/addon/month-year-view-for-tweek/

## New version

1. https://addons.mozilla.org/developers/ → the add-on → **Upload New Version**. Never
   submit it as a new add-on: its id is taken.
2. Compatible with Firefox on desktop only, not Android.
3. Source code: **No**. The package holds the plain source, nothing is minified or generated.
4. **Release notes:** paste what `npm run pack` prints, from [CHANGELOG.md](../CHANGELOG.md).
5. Paste the note for the reviewer from [LISTING.md](LISTING.md).
6. **Edit Product Page:** update the description and pictures if they changed.

## Product page

Mozilla does not take these from the package:

- **Icon:** `icon-firefox.png`.
- **Pictures:** listed in [LISTING.md](LISTING.md).
- **Experimental:** off. It makes the add-on harder to find.
- **Category:** the closest to planning or productivity, not "Other".
- **Tags:** the closest ones offered.
