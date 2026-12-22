from __future__ import annotations

import argparse
import os
import secrets
import sys
import threading

import uvicorn

from . import __version__
from .config import load_config
from .lifetime import bind, claim_stdin, watch
from .logging_setup import setup_logging
from .main import create_app


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="oppwire", description="Run the Oppwire backend sidecar.")
    parser.add_argument("--version", action="store_true", help="Print the version and exit.")
    parser.add_argument("--check-config", action="store_true", help="Validate configuration and exit without starting the server.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.version:
        print(f"oppwire {__version__}")
        return 0
    if args.check_config:
        try:
            config = load_config()
        except Exception as e:  # noqa: BLE001 - the check command reports any load failure as its answer
            print(f"Configuration error: {e}", file=sys.stderr)
            return 1
        print(f"Configuration OK: data_dir={config.data_dir} port={config.port}")
        return 0

    setup_logging()
    config = load_config()
    try:
        sock = bind(config.port)  # before anything else: a second copy must not migrate or start workers
    except OSError:
        print(f"OPPWIRE_ERROR=Port {config.port} is already in use. Another copy of Oppwire may be running.", flush=True)
        raise SystemExit(1) from None
    admin_token = secrets.token_urlsafe(32)
    server = uvicorn.Server(uvicorn.Config(create_app(config, admin_token), log_config=None, access_log=False))
    if os.environ.get("OPPWIRE_EXIT_WITH_PARENT") == "1":
        threading.Thread(target=watch, args=(claim_stdin(), lambda: setattr(server, "should_exit", True), lambda: os._exit(0)),
                         daemon=True).start()
    # The one and only place the token is emitted; Tauri reads this line from the sidecar's stdout.
    print(f"OPPWIRE_ADMIN_TOKEN={admin_token}", flush=True)
    server.run(sockets=[sock])
    return 0


if __name__ == "__main__":
    sys.exit(main())
