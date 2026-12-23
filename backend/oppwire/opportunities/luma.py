"""Luma's keyless public discovery API."""
from __future__ import annotations

import asyncio

import httpx
from pydantic import ValidationError

from ..schemas import PostIn
from .normalize import (
    FetchError,
    FetchResult,
    iso,
    join_parts,
    lines_text,
    money,
    parse_dt,
    send_with_retries,
)
from .settings import OpportunitySettings

BOOTSTRAP = "https://api.lu.ma/discover/bootstrap-page"
EVENTS = "https://api.lu.ma/discover/get-paginated-events"
EVENT_DETAIL = "https://api.lu.ma/event/get"
PAGE_SIZE = 50
MAX_PAGES_PER_AREA = 4
DELAY_SECONDS = 0.25
DETAIL_LIMIT = 30
DETAIL_CACHE_SIZE = 2000


async def _json_get(client: httpx.AsyncClient, url: str, params: dict, label: str) -> dict:
    response = await send_with_retries(lambda: client.get(url, params=params), f"Luma {label}")
    if response.status_code != 200:
        raise FetchError(f"Luma {label} request failed (HTTP {response.status_code}).")
    try:
        payload = response.json()
    except ValueError:
        raise FetchError(f"Luma {label} returned invalid JSON.") from None
    if not isinstance(payload, dict):
        raise FetchError(f"Luma {label} returned an unexpected response.")
    return payload


async def fetch_places(client: httpx.AsyncClient) -> list[dict]:
    """Curated Luma places for the settings UI."""
    payload = await _json_get(client, BOOTSTRAP, {}, "places")
    rows = payload.get("places")
    if not isinstance(rows, list):
        raise FetchError("Luma places returned an unexpected response.")
    places = []
    for row in rows:
        place = row.get("place") if isinstance(row, dict) else None
        if not isinstance(place, dict) or not place.get("slug") or not place.get("name"):
            continue
        coordinate = place.get("coordinate") if isinstance(place.get("coordinate"), dict) else {}
        places.append({
            "slug": place["slug"],
            "name": place["name"],
            "api_id": place.get("api_id"),
            "event_count": row.get("event_count") if isinstance(row, dict) else place.get("event_count"),
            "timezone": place.get("timezone"),
            "latitude": coordinate.get("latitude"),
            "longitude": coordinate.get("longitude"),
        })
    return sorted(places, key=lambda p: p["name"].lower())


def _prose_text(node) -> str:
    parts: list[str] = []

    def walk(value) -> None:
        if isinstance(value, list):
            for item in value:
                walk(item)
            return
        if not isinstance(value, dict):
            return
        kind = value.get("type")
        if kind == "list_item":
            if parts and not parts[-1].endswith("\n"):
                parts.append("\n")
            parts.append("- ")
        if isinstance(value.get("text"), str):
            parts.append(value["text"])
        walk(value.get("content") or [])
        if kind in {"paragraph", "heading", "list_item"}:
            parts.append("\n")

    walk(node)
    lines = []
    for line in "".join(parts).splitlines():
        line = " ".join(line.split())
        if line:
            lines.append(line)
    return "\n".join(lines)


def _detail_text(entry: dict) -> str:
    detail = entry.get("detail") if isinstance(entry.get("detail"), dict) else {}
    return _prose_text(detail.get("description_mirror"))


def _detail_categories(entry: dict) -> list[str]:
    detail = entry.get("detail") if isinstance(entry.get("detail"), dict) else {}
    names = []
    for category in detail.get("categories") or []:
        if isinstance(category, dict) and isinstance(category.get("name"), str) and category["name"].strip():
            names.append(category["name"].strip())
    return names[:4]


def _host_names(entry: dict) -> list[str]:
    names = []
    for host in entry.get("hosts") or []:
        if isinstance(host, dict) and isinstance(host.get("name"), str) and host["name"].strip():
            names.append(host["name"].strip())
    return names


def normalize(entry: dict) -> PostIn | None:
    event = entry.get("event") if isinstance(entry.get("event"), dict) else {}
    api_id = entry.get("api_id") or event.get("api_id")
    name = (event.get("name") or "").strip()
    if not api_id or not name or event.get("visibility") not in (None, "public"):
        return None
    calendar = entry.get("calendar") if isinstance(entry.get("calendar"), dict) else {}
    hosts = _host_names(entry)
    author = calendar.get("name") if calendar.get("name") and not calendar.get("is_personal") else None
    author = author or (", ".join(hosts[:2]) if hosts else "Luma")
    starts, ends = iso(event.get("start_at") or entry.get("start_at")), iso(event.get("end_at"))
    geo = event.get("geo_address_info") if isinstance(event.get("geo_address_info"), dict) else {}
    online = event.get("location_type") in {"online", "virtual"} or bool((event.get("virtual_info") or {}).get("has_access"))
    location = "Online" if online else (geo.get("full_address") or geo.get("city_state") or join_parts(geo.get("city"), geo.get("region"), geo.get("country")))
    ticket = entry.get("ticket_info") if isinstance(entry.get("ticket_info"), dict) else {}
    price = ticket.get("price") if isinstance(ticket.get("price"), dict) else {}
    cost = "Free" if ticket.get("is_free") is True else money(price.get("cents"), price.get("currency"))
    availability = str(entry.get("registration_availability") or "").replace("_", " ").strip()
    slug = event.get("url") or api_id
    lines = [
        name,
        "Type: Event",
        f"Host: {author}",
        f"Location: {location}" if location else None,
        f"Starts: {starts}" if starts else None,
        f"Ends: {ends}" if ends else None,
        f"Registration: {availability}" if availability else None,
        f"Price: {cost}" if cost else None,
        f"Categories: {', '.join(_detail_categories(entry))}" if _detail_categories(entry) else None,
    ]
    calendar_slug = calendar.get("slug")
    return PostIn(
        source="luma",
        native_id=str(api_id),
        kind="event",
        author=author[:256],
        author_url=f"https://lu.ma/{calendar_slug}" if isinstance(calendar_slug, str) and calendar_slug else None,
        text=lines_text(lines, _detail_text(entry)),
        url=f"https://lu.ma/{slug}",
        posted_at=parse_dt(event.get("start_at") or entry.get("start_at")),
        extractor_version="luma-discover-1",
    )


async def _detail(client: httpx.AsyncClient, api_id: str) -> dict | None:
    try:
        response = await send_with_retries(lambda: client.get(EVENT_DETAIL, params={"event_api_id": api_id}), "Luma event detail", attempts=2)
    except FetchError:
        return None
    if response.status_code != 200:
        return None
    try:
        payload = response.json()
    except ValueError:
        return None
    return payload if isinstance(payload, dict) else None


async def _area(client: httpx.AsyncClient, coordinate: dict | None, enriched: set[str], budget: list[int]) -> tuple[list[PostIn], int, bool]:
    params: dict = {"pagination_limit": PAGE_SIZE}
    if coordinate:
        params["latitude"] = coordinate["latitude"]
        params["longitude"] = coordinate["longitude"]
    posts, pages, cursor = [], 0, None
    truncated = False
    for _ in range(MAX_PAGES_PER_AREA):
        query = dict(params)
        if cursor:
            query["pagination_cursor"] = cursor
        payload = await _json_get(client, EVENTS, query, "events")
        pages += 1
        entries = payload.get("entries")
        if not isinstance(entries, list):
            raise FetchError("Luma events returned an unexpected response.")
        for entry in entries:
            if isinstance(entry, dict) and budget[0] > 0:
                event = entry.get("event") if isinstance(entry.get("event"), dict) else {}
                api_id = entry.get("api_id") or event.get("api_id")
                if api_id and str(api_id) not in enriched:
                    detail = await _detail(client, str(api_id))
                    budget[0] -= 1
                    if detail is not None:
                        entry = {**entry, "detail": detail}
                        enriched.add(str(api_id))
                    await asyncio.sleep(DELAY_SECONDS)
            try:
                post = normalize(entry) if isinstance(entry, dict) else None
            except ValidationError:
                post = None
            if post:
                posts.append(post)
        if not payload.get("has_more") or not payload.get("next_cursor"):
            break
        cursor = payload["next_cursor"]
        await asyncio.sleep(DELAY_SECONDS)
    else:
        truncated = True
    return posts, pages, truncated


async def fetch(client: httpx.AsyncClient, settings: OpportunitySettings, state: dict) -> FetchResult:
    enriched = {str(x) for x in state.get("enriched", []) if isinstance(x, str)} if isinstance(state.get("enriched"), list) else set()
    budget = [DETAIL_LIMIT]
    areas: list[dict | None] = [None] if settings.luma.local else []
    if settings.luma.places:
        places = await fetch_places(client)
        by_slug = {place["slug"]: place for place in places}
        for slug in settings.luma.places:
            place = by_slug.get(slug)
            coordinate = {"latitude": place.get("latitude"), "longitude": place.get("longitude")} if place else None
            if coordinate and isinstance(coordinate["latitude"], (int, float)) and isinstance(coordinate["longitude"], (int, float)):
                areas.append(coordinate)
    found: dict[str, PostIn] = {}
    pages = 0
    truncated = False
    for area in areas:
        posts, used, capped = await _area(client, area, enriched, budget)
        pages += used
        truncated = truncated or capped
        for post in posts:
            found[post.native_id] = post
        await asyncio.sleep(DELAY_SECONDS)
    return FetchResult(posts=list(found.values()), state={"enriched": sorted(enriched)[-DETAIL_CACHE_SIZE:]}, pages=pages, truncated=truncated)
