<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/oppwire-horizontal-on-dark.svg">
    <img src="assets/logo/oppwire-horizontal.svg" alt="Oppwire" width="360">
  </picture>
</h1>

<p align="center"><strong>Your feeds, filtered into opportunities.</strong></p>

<p align="center">
  <a href="https://github.com/chethanyadav456/Oppwire/releases/latest"><img src="https://img.shields.io/github/v/release/chethanyadav456/Oppwire" alt="Latest release"></a>
  <a href="https://github.com/chethanyadav456/Oppwire/actions/workflows/ci.yml"><img src="https://github.com/chethanyadav456/Oppwire/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/chethanyadav456/Oppwire" alt="Apache 2.0 license"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-blue" alt="macOS, Windows and Linux">
</p>

<p align="center">
  <a href="https://oppwire.xyz/docs/">Docs</a> ·
  <a href="#install">Install</a> ·
  <a href="https://chromewebstore.google.com/detail/oppwire/foanlkecblbgdabeegkhljbbfmlbninf">Chrome extension</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

> 🚧 Early development: expect rough edges. It runs on macOS, Windows and Linux.

Oppwire is a self-hosted desktop app that reads your social feeds and public opportunity sites, then turns them into a categorised, prioritised stream of the events, opportunities and new ideas you would otherwise miss.

## Oppwire screenshots

The app running with its built-in sample data.

<p><img src="assets/screenshots/feed.png" alt="Feed with a post open in the detail panel, showing its deadline and why it matched"></p>

<table>
  <tr>
    <td width="50%"><img src="assets/screenshots/today.png" alt="Today screen: posts that need attention, sorted by deadline"></td>
    <td width="50%"><img src="assets/screenshots/calendar.png" alt="Calendar month view with event and opportunity deadlines"></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/screenshots/sources.png" alt="Sources and Sync screen with browser sources, opportunity sites and paired browsers"></td>
    <td width="50%"><img src="assets/screenshots/ai-settings.png" alt="AI Settings screen with provider choices and image text reading"></td>
  </tr>
</table>

## Why Oppwire

Useful information is buried in noisy feeds. It is spread across platforms, hidden in videos and images, and repeated in slightly different forms. Keeping up means doomscrolling, or checking several news sites and blogs by hand.

Oppwire does that reading for you, on your own machine, and shows you what matters and why. It only informs: no application tracking, no automatic actions.

## What works today

- Chrome extension (Manifest V3) that reads posts as you scroll Instagram, LinkedIn, X and YouTube, queues them offline and sends them to the local backend
- One-time pairing code to link the extension to the desktop app; devices can be revoked
- Local backend (FastAPI + SQLite) that ingests posts and public listings from Devfolio, Unstop and Luma, then classifies them as opportunity, event, concept, news or noise, with a priority from 1 to 5
- Its own classifier: a multilingual embedding model on your machine (about 120 MB, downloaded on first run) under keyword rules for promos, deadlines and urgency. It learns categories from your corrections, and once you have kept and dismissed five posts each it moves similar ones up or down a step
- Reads the text in post images with Tesseract (install it yourself, `brew install tesseract` on macOS) or your AI provider, then classifies the post with it
- Reads video posts: YouTube captions, otherwise speech transcribed on your machine with faster-whisper (videos up to 15 minutes; the model is downloaded on first use)
- Optional AI providers: Claude Code CLI, Anthropic, Gemini, OpenRouter, any OpenAI-compatible API or Ollama. Off by default; API keys are kept in the OS keychain
- Tauri desktop app (React + Vite) with Today, Feed, Calendar, Sources, AI Settings and Preferences screens, customisable sidebar feeds, a command palette and keyboard shortcuts

## Install

1. Download the installer for macOS, Windows or Linux from the [latest release](https://github.com/chethanyadav456/Oppwire/releases/latest).
2. Add the [Oppwire extension](https://chromewebstore.google.com/detail/oppwire/foanlkecblbgdabeegkhljbbfmlbninf) from the Chrome Web Store.
3. In the app, open **Sources**, click **Pair new browser** and enter the code in the extension popup.

The installers are not signed yet, so your system warns you on first launch:

- **macOS:** open the app once, then go to **System Settings > Privacy & Security** and click **Open Anyway**.
- **Windows:** in the SmartScreen box, click **More info**, then **Run anyway**.

Full guide: [Getting started](https://oppwire.xyz/docs/getting-started/).

## How it works

```mermaid
flowchart LR
    EXT[Browser extension<br/>Instagram, LinkedIn, X, YouTube] --> API[Local backend<br/>127.0.0.1]
    SITES[Public listings<br/>Devfolio, Unstop, Luma] --> API
    API --> MEDIA[Image text, captions,<br/>speech]
    MEDIA --> CLS[Classify and<br/>prioritise]
    CLS --> DB[(SQLite)]
    DB --> APP[Desktop app]
```

## Privacy

- Local-first: everything runs on your own machine.
- No Oppwire server, no account. The backend listens on `127.0.0.1` only and accepts requests only from the paired extension and the app.
- Your logged-in sessions stay in your own browser.
- AI providers are off by default. With a hosted provider (including Claude Code CLI), post text is sent to that provider. The core never depends on one.
- Models (classifier and speech) are downloaded from Hugging Face the first time they are needed. Your posts and feedback are not sent with them.
- A released build asks GitHub at start whether there is a newer version. It installs nothing until you click.
- Opportunity collection reads public listing endpoints on Devfolio, Unstop and Luma without accounts or cookies.

## Sources

| Source | Collection method | Status |
| --- | --- | --- |
| YouTube | Browser extension (Data API + captions planned) | Extractor built |
| Instagram | Browser extension | Extractor built |
| LinkedIn | Browser extension | Extractor built |
| X | Browser extension | Extractor built |
| Devfolio | Public listing endpoint | Collector built |
| Unstop | Public listing endpoint | Collector built |
| Luma | Public discovery endpoints | Collector built |
| Telegram | To be decided | Planned later |
| Discord | To be decided | Planned later |
| Email newsletters | To be decided | Planned later |

Not planned for v1: WhatsApp, application tracker, multi-user or sync, alerts outside the app.

## Roadmap

- [ ] Signed installers on every platform
- [x] Extension in the Chrome Web Store
- [ ] Merging the same item seen on different platforms
- [ ] Search and desktop notifications
- [ ] Telegram, Discord, email newsletters

Not planned: WhatsApp, application tracking, automatic actions.

## Development

Requirements: Node 22+, Rust (via rustup), Python 3.12 with [uv](https://docs.astral.sh/uv/). Tesseract for reading image text.

```sh
# Desktop app + backend (starts vite and the Python backend for you)
cd app && npm install
PATH=$HOME/.cargo/bin:$PATH npm run dev

# Tests
cd backend && uv run pytest
cd app && npm test
cd extension && npm test

# Release build: freezes the backend with PyInstaller, then bundles the app (.app and .dmg)
cd app && npm run tauri:build
```

When developing, load the extension straight from `extension/`.

Both `npm run dev` and `tauri build` fail if `app/src-tauri/binaries/oppwire-backend-<target-triple>` is missing. `npm run sidecar` builds the real one; for dev only, an empty file with that name is enough (`touch app/src-tauri/binaries/oppwire-backend-aarch64-apple-darwin` on Apple Silicon). A local build is unsigned. On Windows, build the sidecar from Git Bash with `bash scripts/build-sidecar.sh`.

What the installed app needs besides itself: Tesseract for text in images (`brew install tesseract`, `apt install tesseract-ocr`, or the UB Mannheim installer on Windows), and on Linux a Secret Service keyring (GNOME Keyring or KWallet) to store API keys.

## Releasing

1. Run `node app/scripts/release.mjs bump X.Y.Z`. It sets the version in the app, backend and extension files. Then run `npm install` in `app/`, `cargo check` in `app/src-tauri/` and `uv lock` in `backend/` so the lockfiles follow, add a section to `CHANGELOG.md`, and merge it to `main`.
2. Push a tag `vX.Y.Z`. The Release workflow builds macOS (Apple Silicon and Intel), Windows and Linux (AppImage and `.deb`) and leaves a **draft** release.
3. Try the installers and `oppwire-extension.zip`, then publish the draft. Installed apps see only published releases.

A manual run of the workflow builds the same files without creating a release.

Downloads and updates work only while the repository is public. A `.deb` install does not update itself.

### Signing

Each part is skipped, with a notice on the run, until its secrets exist (repository Settings, Secrets and variables, Actions). Never commit any of them.

| Name | Kind | What it is |
| --- | --- | --- |
| `APPLE_CERTIFICATE` | secret | Your "Developer ID Application" certificate exported as `.p12`, then `base64 -i certificate.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | secret | The password you set when exporting it |
| `APPLE_SIGNING_IDENTITY` | secret | Its full name, from `security find-identity -v -p codesigning` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | secrets | For notarization: your Apple ID, an app-specific password, and the team ID |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | secrets | The update key: `npx tauri signer generate -w ~/.tauri/oppwire.key` in `app/` |
| `UPDATER_PUBKEY` | variable | The contents of `~/.tauri/oppwire.key.pub` |
| `SIGNPATH_API_TOKEN` | secret | Windows signing, from your SignPath project |
| `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_POLICY_SLUG` | variables | Also from SignPath |

Keep a copy of the update key somewhere safe: if it is lost, installed apps can never be updated again.

SignPath Foundation signs open-source projects for free once the repository is public. It asks for a published code signing policy and a credit line, and each release is approved by hand: approve both requests (programs, then installer) within an hour of each, or the Windows build fails.

Signing a build on your own Mac fails if a `xattr` installed by Python comes first on your `PATH`; put `/usr/bin` ahead of it.

## Responsible use

Collecting data from social platforms may conflict with their terms of service. Oppwire is intended for personal use on your own account and reads at a human pace. You are responsible for how you use it.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Contributors

<a href="https://github.com/chethanyadav456/Oppwire/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=chethanyadav456/Oppwire&cache=20261219" alt="Oppwire contributors" />
</a>

## License

[Apache License 2.0](LICENSE). Copyright 2026 Chethan Yadav.
