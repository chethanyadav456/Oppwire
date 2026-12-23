"""Shared cleanup and result types for opportunity-site adapters."""
from __future__ import annotations

import asyncio
import random
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from html.parser import HTMLParser
from typing import ClassVar

import httpx

from ..schemas import PostIn

MAX_LISTING_CHARS = 4000


class FetchError(Exception):
    """A source failed in a way that is safe to show in the app."""


RETRY_STATUSES = {429, 500, 502, 503, 504}


async def send_with_retries(request: Callable[[], Awaitable[httpx.Response]], label: str, attempts: int = 3) -> httpx.Response:
    """Small exponential backoff for transient public-endpoint failures."""
    for attempt in range(attempts):
        try:
            response = await request()
        except (httpx.HTTPError, httpx.InvalidURL) as e:
            if attempt == attempts - 1:
                raise FetchError(f"{label} request failed ({type(e).__name__}).") from None
        else:
            if response.status_code not in RETRY_STATUSES or attempt == attempts - 1:
                return response
        await asyncio.sleep((2 ** attempt) + random.uniform(0, 0.25))
    raise FetchError(f"{label} request failed.")


@dataclass
class FetchResult:
    posts: list[PostIn]
    state: dict = field(default_factory=dict)
    pages: int = 0
    truncated: bool = False


class _HTMLText(HTMLParser):
    BLOCKS: ClassVar[set[str]] = {"address", "article", "aside", "blockquote", "br", "div", "dl", "dt", "dd", "figure", "footer", "h1", "h2", "h3",
              "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "table", "td", "th", "tr", "ul"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def _break(self) -> None:
        if self.parts and not self.parts[-1].endswith("\n"):
            self.parts.append("\n")

    def handle_starttag(self, tag, attrs):
        if tag == "li":
            self._break()
            self.parts.append("- ")
        elif tag in self.BLOCKS:
            self._break()

    def handle_endtag(self, tag):
        if tag in self.BLOCKS:
            self._break()

    def handle_data(self, data):
        self.parts.append(data)


def html_text(value: str | None) -> str:
    """HTML to readable plain text. Remote markup is never rendered."""
    if not value:
        return ""
    parser = _HTMLText()
    try:
        parser.feed(value)
        parser.close()
    except Exception:  # HTMLParser is forgiving, but remote markup is untrusted input  # noqa: BLE001
        return ""
    lines = []
    for line in "".join(parser.parts).splitlines():
        line = re.sub(r"[\t\r\f\v ]+", " ", line).strip()
        if line:
            lines.append(line)
    return "\n".join(lines)


def clean_text(value: str | None, limit: int = MAX_LISTING_CHARS) -> str:
    text = re.sub(r"\n{3,}", "\n\n", (value or "").strip())
    if len(text) <= limit:
        return text
    return text[:limit - 1].rstrip() + "…"


def parse_dt(value) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        raw = value[:-1] + "+00:00" if value.endswith("Z") else value
        out = datetime.fromisoformat(raw)
    except ValueError:
        return None
    return out.replace(tzinfo=UTC) if out.tzinfo is None else out


def iso(value) -> str | None:
    dt = parse_dt(value)
    return dt.isoformat() if dt else None


def join_parts(*parts: str | None) -> str:
    seen, out = set(), []
    for part in parts:
        part = (part or "").strip()
        key = part.lower()
        if part and key not in seen:
            seen.add(key)
            out.append(part)
    return ", ".join(out)


def lines_text(lines: list[str | None], description: str = "") -> str:
    body = "\n".join(line for line in lines if line)
    if description:
        body = f"{body}\n\n{description}" if body else description
    return clean_text(body)


def money(cents, currency: str | None) -> str | None:
    if not isinstance(cents, int) or cents < 0:
        return None
    code = (currency or "").upper() or "USD"
    if cents == 0:
        return "Free"
    amount = cents / 100
    return f"{amount:.2f} {code}"
