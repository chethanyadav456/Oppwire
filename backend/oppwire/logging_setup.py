"""Structured JSON logs. Callers pass only ids/counts/status, never post text, tokens or keys."""
from __future__ import annotations

import json
import logging
import os
import sys
from datetime import UTC, datetime

_EXTRA_KEYS = ("event", "method", "path", "status", "ms", "accepted", "duplicates", "extension_id", "provider", "model", "count", "error")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out = {
            "ts": datetime.now(UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname.lower(),
            "logger": record.name,
            "msg": record.getMessage(),
        }
        for k in _EXTRA_KEYS:
            if hasattr(record, k):
                out[k] = getattr(record, k)
        if record.exc_info and record.exc_info[0]:
            # type only: tracebacks can embed request data
            out["exc"] = record.exc_info[0].__name__
        return json.dumps(out)


def setup_logging(level: int = logging.INFO) -> None:
    if sys.stderr is None:  # a windowed Windows app passes none, and progress bars write to it directly
        sys.stderr = open(os.devnull, "w", encoding="utf-8")  # noqa: SIM115 - the stderr replacement must stay open for the process lifetime
    h = logging.StreamHandler(sys.stderr)  # stdout is reserved for the admin-token handshake
    h.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [h]
    root.setLevel(level)
    logging.getLogger("httpx").setLevel(logging.WARNING)  # httpx logs full URLs at info
