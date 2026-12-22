# Contributing to Oppwire

Thanks for helping. Bug reports, broken-site reports, docs fixes and code are all welcome.

## Before you start

- **Small fix:** open a pull request directly.
- **New feature or new source:** open an issue first, so we can agree on the shape before you build it.
- **Security problem:** do not open an issue. See [SECURITY.md](SECURITY.md).
- **Unsure where to ask?** [SUPPORT.md](SUPPORT.md) lists the channels. Accessibility expectations for the app are in [ACCESSIBILITY.md](ACCESSIBILITY.md).

## Set up

You need Node 22+, Rust (via rustup) and Python 3.12 with [uv](https://docs.astral.sh/uv/). Tesseract is optional.

```sh
git clone https://github.com/chethanyadav456/Oppwire.git
cd Oppwire/app && npm install
npm run sidecar   # builds the backend binary the app needs
npm run dev
```

Load `extension/` in `chrome://extensions` (Developer mode, Load unpacked) and pair it from the app.

## Test

Run the tests for what you changed:

```sh
cd backend && uv run pytest
cd app && npm run typecheck && npm test
cd extension && npm install && npm test
cd landing && npm install && npm run build && npm test
```

## Good first contributions

- **A broken extractor.** Sites change their markup often. Extractors are in `extension/extractors/`, with page fixtures under `extension/test/`. Remove names and personal content from any fixture you add.
- **Docs.** Pages are Markdown in `landing/src/pages/docs/`.
- **Testing an installer** on Windows or Linux and reporting what happened.

## Pull requests

- One change per pull request, with a short description of why.
- Add or update a test when behaviour changes.
- Never commit API keys, cookies, tokens or real feed data.
- Oppwire only informs. Features that apply, post, follow or message for the user will not be accepted.

## License

By submitting a contribution you agree that it is licensed under the terms in [LICENSE](LICENSE), and that you have the right to submit it.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
