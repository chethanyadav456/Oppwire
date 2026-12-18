# Accessibility

Oppwire helps people keep up with events and opportunities buried in their feeds. That only works if everyone can read, navigate and act on what it shows. If you use a keyboard, a screen reader, zoom, a high-contrast setting or reduced motion, you should be able to use the desktop app, the browser extension and the website, and to contribute to them.

This document covers what we are working toward, what we ask of contributors, how to report a barrier, and the barriers we already know about. Oppwire is in early development and maintained by one person, so it describes effort and intent, not a finished result.

## Priorities

We have not had Oppwire evaluated for accessibility, so we make no claim of conformance with any standard. WCAG 2.2 AA is our aspirational target for the app, the extension popup and the website. It is a goal, not a verified status.

In order, we care most about:

- **Keyboard use.** Every screen, dialog and menu should work without a mouse, with a visible focus indicator. The app has a command palette and keyboard shortcuts for this.
- **Screen readers.** Controls need clear names, dialogs need to announce themselves, and changes such as a toast or a new post should be announced.
- **Readable content.** Enough contrast in both light and dark themes, text that survives zooming and larger text sizes, and meaning that never depends on color alone (for example, post priority and deadlines).
- **Motion.** Animation should respect the system "reduce motion" setting.
- **Plain language.** Labels, errors and docs should be short and clear.

The website already has a skip link, a visible focus outline, and a reduced-motion rule in its stylesheet. These have not been verified with assistive technology.

## Contributor expectations

For any user-facing change to the app, extension, website or docs:

- Make it work with the keyboard alone, and keep the focus indicator visible.
- Give buttons, icon-only controls and form fields an accessible name. Give images meaningful `alt` text, or empty `alt` if they are decorative.
- Do not use color as the only signal. Check contrast in both themes.
- Respect `prefers-reduced-motion` for new animation.
- Use semantic elements (`button`, `a`, headings, lists) before adding ARIA.
- In the pull request, say how you checked: for example "tabbed through the new dialog", "tested with VoiceOver in Safari", or "zoomed to 200%". Say so honestly if you did not check something. Screenshots are welcome but not required.

The desktop app test suite includes automated accessibility markup and token-contrast checks in [app/src/lib/a11y.test.ts](app/src/lib/a11y.test.ts) (run with `npm test` in `app/`). They verify accessible names on controls and images, ARIA roles and relationships across every screen, calendar grid roving tabindex, focus-visible and reduced-motion stylesheet rules, and WCAG AA contrast ratios for the dark and light theme tokens. They do not replace testing with a live screen reader or keyboard-only walkthrough in the running app.

## Reporting accessibility issues

If something in Oppwire blocks you or makes a task hard, please tell us. You do not need to say anything about yourself or a disability.

Open an issue at [github.com/chethanyadav456/Oppwire/issues/new/choose](https://github.com/chethanyadav456/Oppwire/issues/new/choose) and use the **Bug** template. Start the title with "Accessibility:" so it is easy to find.

Helpful details, all optional:

- What you were trying to do, and what happened instead
- Where it happened: the app screen, the extension popup, or the page URL
- Browser or app version, and operating system
- Any assistive technology you use, with its version
- A screenshot or recording, if that is easy for you

### Severity

We use these labels when we triage. You do not need to pick one.

- **Blocker:** a task cannot be completed at all. Example: a dialog traps keyboard focus, or pairing the extension is impossible with a screen reader.
- **Major:** the task can be completed, but only with great difficulty or a workaround. Example: a control has no accessible name, so it has to be guessed.
- **Minor:** an annoyance that does not stop the task. Example: a focus outline is faint on one screen.

### How we respond

- We aim to acknowledge a report within a week. This is a best-effort target from a single maintainer, not a guarantee.
- Blockers are handled before new features. Major and minor issues are scheduled as time allows.
- We will say if we cannot fix something soon, and share a workaround when we know one.
- When a fix is ready, we will ask you to try it, if you are willing, before we close the issue.

## Ownership and maintenance

The project maintainer ([@chethanyadav456](https://github.com/chethanyadav456)) is responsible for accessibility. That means triaging reports, reviewing pull requests against the expectations above, and keeping this document accurate. We review this file when we publish a release. If maintainership changes, this file and the open accessibility issues transfer with the repository.

## Supported environments

We have not run a formal test matrix. What we build and use day to day:

- **Desktop app:** macOS, Windows and Linux (Tauri). Most development happens on macOS.
- **Browser extension:** Chrome (Manifest V3).
- **Website and docs:** current versions of major desktop browsers.

We have not systematically tested any screen reader, switch device, voice control or screen magnifier with Oppwire. Do not assume support for a specific combination until it appears here as tested.

## Known limitations

This is what we know we have not checked, rather than a claim that nothing is wrong:

- **Live assistive technology:** The desktop app has had a code-level and automated markup pass for keyboard navigation, focus order, visible focus, ARIA labels, and calendar grid navigation, and the extension popup has not yet been tested with a screen reader (such as VoiceOver, NVDA, or Orca), so real-world screen reader announcements and live updates are not yet verified.
- **Extension popup and website:** Color contrast, keyboard use, and screen reader labels in the browser extension popup have not been audited in this pass.
- Priority and category are shown with icons and color. Labels accompany them in lists and chips, though full non-color usability across every screen has not been evaluated with users.
- The extension reads other sites such as Instagram, LinkedIn, X and YouTube. Oppwire does not control their accessibility.
- Docs screenshots have short text descriptions, which may not capture everything they show.

Tracked barriers will be linked here as they are filed.

## Feedback and improvements

To suggest a change to this statement or to how we handle accessibility, open an issue with the **Feature** template or send a pull request editing this file. Barriers you are hitting right now belong in the reporting process above.
