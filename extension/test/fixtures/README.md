# Fixtures

These files are **synthetic**: hand-written to mirror the DOM structure each extractor's selectors target.
They prove the extraction logic, not that the selectors still match the live site.

To validate against the real site, capture a real page with `scripts/capture-fixture.js`, drop it in the
matching folder, and add an assertion in `extractors.test.js`. Review captures for private content first.

## Login-wall and captcha fixtures

`detectblock.test.js` walks a table of `<site>/<state>.html` fixtures and the URL the tab pretends to be on.
When a site redesign breaks a login-wall marker: update the fixture to what the site serves now, fix the
selector in `content/autoscroll.js`, and say which page showed it. Adding a case is one fixture file plus one row in the table.
