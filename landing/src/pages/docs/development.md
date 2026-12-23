---
layout: ../../layouts/Docs.astro
title: Architecture and development
description: How Oppwire is built and how to work on it.
---

# Architecture and development

## Architecture

| Folder | What it is |
| --- | --- |
| `app/` | Tauri 2 desktop app, React and Vite |
| `backend/` | Python 3.12, FastAPI, SQLAlchemy, SQLite. Runs as a Tauri sidecar |
| `extension/` | Manifest V3 extension, plain JavaScript |
| `landing/` | This website, Astro |

The extension pairs once, then posts batches to the backend. A separate backend collector polls public listings from Devfolio, Unstop and Luma. Background workers read media and classify. The app reads results and custom feed definitions over the local API.

## Run it

```sh
cd app && npm install
npm run sidecar   # builds the backend binary the app needs
npm run dev
```

## Test it

```sh
cd backend && uv run pytest
cd app && npm run typecheck && npm test && npm run build
cd extension && npm test
cd landing && npm run build && npm test
```

## Helper scripts

| Script | What it does |
| --- | --- |
| `extension/scripts/capture-fixture.js` | Paste into a page's DevTools console to save a scrubbed HTML fixture for extractor tests |
| `extension/scripts/gen-extension-key.mjs` | Generates the extension key used for a stable id in local builds |
| `backend/scripts/eval_classifier.py` | Checks the local model trained on seed posts still beats the keyword rules |
| `backend/scripts/smoke_sidecar.py` | Exercises the sidecar the desktop app embeds |

## Configuration

The backend keeps its state in a data directory (`~/.oppwire` by default, override with `OPPWIRE_DATA_DIR`). The port and extension id live in `<data_dir>/config.json`; `OPPWIRE_PORT` and `OPPWIRE_EXTENSION_ID` environment variables override them. AI provider keys never land there: they stay in the OS keyring.

## Contribute

Read [CONTRIBUTING.md](https://github.com/chethanyadav456/oppwire/blob/main/CONTRIBUTING.md) first. A broken site extractor, under `extension/extractors/`, is a good first fix. There is a backend overview in [backend/README.md](https://github.com/chethanyadav456/oppwire/blob/main/backend/README.md).
