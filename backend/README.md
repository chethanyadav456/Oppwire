# Oppwire backend

Python 3.12, FastAPI, SQLAlchemy and SQLite. Runs as a sidecar of the desktop app: the Tauri shell spawns it, reads a one-time token from its stdout and talks to it over localhost. It can also run standalone while developing.

```sh
cd backend
uv run pytest                       # the test suite
uv run python -m oppwire            # run standalone (port from config or OPPWIRE_PORT)
```

## Layout

| Path | What it is |
| --- | --- |
| `oppwire/main.py` | FastAPI app assembly, lifespan, worker startup |
| `oppwire/routes/` | The HTTP API the app and extension call |
| `oppwire/db.py` | SQLAlchemy models and session setup (SQLite in the data dir) |
| `oppwire/config.py` | Data directory, port and extension id resolution, `OPPWIRE_*` env overrides |
| `oppwire/llm/` | Classification providers: the local model plus OpenAI-compatible, Ollama, Anthropic and Claude CLI adapters |
| `oppwire/llm/worker.py` | The classify loop: batches posts through the configured provider |
| `oppwire/media/` | Media workers: image download and OCR, video download, captions and transcription |
| `oppwire/opportunities/` | Public listing collectors for Devfolio, Unstop and Luma, their settings and their polling worker |
| `oppwire/learn/` | The in-house embedding model the classifier trains from your feedback |
| `oppwire/deps.py` | FastAPI dependencies, including token auth |
| `scripts/eval_classifier.py` | Checks the local model still beats the keyword rules |
| `scripts/smoke_sidecar.py` | Starts a built backend and exercises the app's spawn/stop handshake |

## Conventions

- Provider errors are typed in `llm/base.py`: `NotConfigured` means the user must fix settings, `ProviderUnavailable` means back off and retry later, everything else fails the item with per-post backoff.
- Posts are never charged a retry attempt while a provider is unreachable; they are when the provider answers but cannot read the item. See the media and ranking docs pages for the exact rules.
- Tests use in-memory keyrings and mocked transports. Nothing in the test suite may touch the network or a real keychain.
