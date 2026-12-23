"""Devfolio's keyless public GraphQL hackathon data."""
from __future__ import annotations

import asyncio

import httpx
from pydantic import ValidationError

from ..schemas import PostIn
from .normalize import (
    FetchError,
    FetchResult,
    html_text,
    iso,
    join_parts,
    lines_text,
    parse_dt,
    send_with_retries,
)
from .settings import OpportunitySettings

ENDPOINT = "https://api.devfolio.co/v1/graphql"
PAGE_SIZE = 100
MAX_PAGES = 5
DELAY_SECONDS = 0.2

_FIELDS = """
uuid
slug
name
type
desc
tagline
starts_at
ends_at
is_online
city
state
country
location
timezone
participants_count
team_min
team_size
apply_mode
themes { theme { name } }
settings {
  reg_ends_at
  reg_starts_at
  review
  site
  twitter
  facebook
  telegram
  discord
  medium
  instagram
  slack
  external_apply_url
}
"""

_QUERY = """
query CurrentHackathons($limit: Int!, $offset: Int!, $where: hackathons_bool_exp!, $order: [hackathons_order_by!]) {
  hackathons(where: $where, limit: $limit, offset: $offset, order_by: $order) {
    FIELDS
  }
}
""".replace("FIELDS", _FIELDS)

_STATES = {
    "open": (
        {"_and": [
            {"private": {"_eq": False}},
            {"settings": {"reg_starts_at": {"_lte": "now"}, "reg_ends_at": {"_gte": "now"}}},
        ]},
        {"settings": {"reg_ends_at": "asc"}},
    ),
    "upcoming": (
        {"_and": [
            {"private": {"_eq": False}},
            {"settings": {"reg_starts_at": {"_gte": "now"}}},
        ]},
        {"settings": {"reg_starts_at": "asc"}},
    ),
    "live": (
        {"_and": [
            {"private": {"_eq": False}},
            {"starts_at": {"_lte": "now"}},
            {"ends_at": {"_gte": "now"}},
        ]},
        {"ends_at": "asc"},
    ),
}


def _themes(row: dict) -> list[str]:
    out = []
    for item in row.get("themes") or []:
        if not isinstance(item, dict):
            continue
        theme = item.get("theme") if isinstance(item.get("theme"), dict) else item
        name = theme.get("name")
        if isinstance(name, str) and name.strip():
            out.append(name.strip())
    return out


def normalize(row: dict) -> PostIn | None:
    uuid = row.get("uuid")
    slug = row.get("slug") or ""
    name = (row.get("name") or "").strip()
    if not uuid or not name or row.get("private"):
        return None
    settings = row.get("settings") if isinstance(row.get("settings"), dict) else {}
    starts, ends = iso(row.get("starts_at")), iso(row.get("ends_at"))
    reg_starts, reg_ends = iso(settings.get("reg_starts_at")), iso(settings.get("reg_ends_at"))
    online = bool(row.get("is_online"))
    location = "Online" if online else (row.get("location") or join_parts(row.get("city"), row.get("state"), row.get("country")))
    themes = _themes(row)
    team = None
    if row.get("team_min") and row.get("team_size"):
        team = f"{row['team_min']} to {row['team_size']}"
    elif row.get("team_size"):
        team = f"up to {row['team_size']}"
    lines = [
        name,
        row.get("tagline"),
        "Type: Hackathon",
        f"Mode: {'Online' if online else 'In person'}",
        f"Location: {location}" if location else None,
        f"Registration closes: {reg_ends}" if reg_ends else None,
        f"Registration opens: {reg_starts}" if reg_starts else None,
        f"Starts: {starts}" if starts else None,
        f"Ends: {ends}" if ends else None,
        f"Themes: {', '.join(themes)}" if themes else None,
        f"Team size: {team}" if team else None,
    ]
    url = f"https://{slug}.devfolio.co/" if slug else "https://devfolio.co/hackathons"
    return PostIn(
        source="devfolio",
        native_id=str(uuid),
        kind="hackathon",
        author="Devfolio",
        author_url=settings.get("site") if isinstance(settings.get("site"), str) else None,
        text=lines_text(lines, html_text(row.get("desc"))),
        url=url,
        posted_at=parse_dt(settings.get("reg_starts_at")) or parse_dt(row.get("starts_at")),
        extractor_version="devfolio-graphql-1",
    )


async def _page(client: httpx.AsyncClient, state: str, offset: int) -> list[dict]:
    where, order = _STATES[state]
    variables = {"limit": PAGE_SIZE, "offset": offset, "where": where, "order": order}
    response = await send_with_retries(lambda: client.post(ENDPOINT, json={"query": _QUERY, "variables": variables}), "Devfolio")
    if response.status_code != 200:
        raise FetchError(f"Devfolio request failed (HTTP {response.status_code}).")
    try:
        payload = response.json()
    except ValueError:
        raise FetchError("Devfolio returned invalid JSON.") from None
    if payload.get("errors"):
        raise FetchError("Devfolio rejected the public query.")
    rows = payload.get("data", {}).get("hackathons") if isinstance(payload.get("data"), dict) else None
    if not isinstance(rows, list):
        raise FetchError("Devfolio returned an unexpected response.")
    return [row for row in rows if isinstance(row, dict)]


async def fetch(client: httpx.AsyncClient, settings: OpportunitySettings, state: dict) -> FetchResult:
    del settings, state  # Devfolio is small enough to scan fully within the cap.
    found: dict[str, PostIn] = {}
    pages = 0
    truncated = False
    for name in _STATES:
        completed = False
        for page in range(MAX_PAGES):
            rows = await _page(client, name, page * PAGE_SIZE)
            pages += 1
            for row in rows:
                try:
                    post = normalize(row)
                except ValidationError:
                    post = None
                if post:
                    found[post.native_id] = post
            if len(rows) < PAGE_SIZE:
                completed = True
                break
            await asyncio.sleep(DELAY_SECONDS)
        truncated = truncated or not completed
    return FetchResult(posts=list(found.values()), state={}, pages=pages, truncated=truncated)
