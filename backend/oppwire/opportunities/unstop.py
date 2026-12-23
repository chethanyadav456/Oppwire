"""Unstop's keyless public opportunity search API."""
from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from urllib.parse import urljoin

import httpx
from pydantic import ValidationError

from ..schemas import OpportunityKind, PostIn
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

ENDPOINT = "https://unstop.com/api/public/opportunity/search-result"
BASE = "https://unstop.com/"
PAGE_SIZE = 100
MAX_PAGES = 50
DELAY_SECONDS = 0.25
FULL_SCAN_AFTER = timedelta(hours=24)
FEEDS = ("jobs", "internships", "hackathons", "competitions", "workshops", "quizzes")

_KINDS = {
    "jobs": "job",
    "internships": "internship",
    "hackathons": "hackathon",
    "competitions": "competition",
    "workshops": "workshop",
    "quizzes": "quiz",
}


def _kind(row: dict, feed: str) -> OpportunityKind | None:
    raw_type = str(row.get("type") or feed)
    subtype = str(row.get("subtype") or "")
    if raw_type == "jobs" and (feed == "internships" or subtype == "internships"):
        return "internship"
    kind = _KINDS.get(raw_type)
    return kind if kind in OpportunityKind.__args__ else None


def _names(values, key: str = "name", limit: int = 12) -> list[str]:
    out = []
    for value in values or []:
        if isinstance(value, str):
            name = value
        elif isinstance(value, dict):
            name = value.get(key) or value.get("title") or value.get("name") or value.get("skill_name") or value.get("skill")
        else:
            continue
        if isinstance(name, str) and name.strip() and name.strip() not in out:
            out.append(name.strip())
        if len(out) >= limit:
            break
    return out


def _country(value) -> str:
    if isinstance(value, dict):
        return str(value.get("name") or "")
    return str(value or "")


def _location(row: dict, kind: OpportunityKind) -> str:
    address = row.get("address_with_country_logo") if isinstance(row.get("address_with_country_logo"), dict) else {}
    pieces = [address.get("address"), address.get("city"), address.get("state"), _country(address.get("country"))]
    for value in row.get("locations") or []:
        if isinstance(value, dict):
            pieces.extend([value.get("address"), value.get("city"), value.get("state"), _country(value.get("country"))])
        elif isinstance(value, str):
            pieces.append(value)
    place = join_parts(*pieces)
    if kind in {"job", "internship"}:
        detail = row.get("jobDetail") if isinstance(row.get("jobDetail"), dict) else {}
        raw_mode = str(detail.get("type") or "").replace("_", " ").strip()
        mode = {"in office": "in office", "on field": "on field", "wfh": "work from home", "hybrid": "hybrid"}.get(raw_mode, raw_mode)
        return f"{place} ({mode})" if place and mode else place or mode.title()
    region = str(row.get("region") or "").replace("_", " ").strip()
    if region == "online":
        return "Online"
    return place or region.title()


def _amount_text(value) -> str:
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return f"{value:,}" if isinstance(value, int) else str(value)


def _job_lines(row: dict, kind: OpportunityKind) -> list[str]:
    detail = row.get("jobDetail") if isinstance(row.get("jobDetail"), dict) else {}
    out = []
    timing = str(detail.get("timing") or detail.get("employment_type") or detail.get("job_type") or "").replace("_", " ").strip()
    if timing:
        out.append(f"Employment type: {timing}")
    minimum, maximum = detail.get("min_experience"), detail.get("max_experience")
    if minimum is not None or maximum is not None:
        if minimum not in (None, "") and maximum not in (None, "") and minimum != maximum:
            experience = f"{minimum} to {maximum} years"
        else:
            experience = f"{minimum if minimum not in (None, '') else maximum}+ years"
        out.append(f"Experience: {experience}")
    elif isinstance(detail.get("experience"), (str, int, float)):
        out.append(f"Experience: {detail['experience']}")
    elif isinstance(detail.get("experience_required"), (str, int, float)):
        out.append(f"Experience: {detail['experience_required']}")

    pay_label = "Stipend" if kind == "internship" else "Salary"
    if detail.get("show_salary") and not detail.get("not_disclosed"):
        low, high = detail.get("min_salary"), detail.get("max_salary")
        if low is not None or high is not None:
            currency = str(detail.get("currency") or "").lower()
            unit = "INR" if "rupee" in currency or currency == "inr" else str(detail.get("currency") or "").upper()
            period = {"annually": "per year", "monthly": "per month", "weekly": "per week", "daily": "per day"}.get(str(detail.get("pay_in") or ""), str(detail.get("pay_in") or "")).strip()
            if low not in (None, "") and high not in (None, "") and low != high:
                amount = f"{_amount_text(low)} to {_amount_text(high)}"
            else:
                amount = _amount_text(low if low not in (None, "") else high)
            out.append(f"{pay_label}: {unit + ' ' if unit else ''}{amount}{f' {period}' if period else ''}")
    else:
        for key in ("salary", "ctc", "stipend"):
            value = detail.get(key)
            if isinstance(value, (str, int, float)) and str(value).strip():
                out.append(f"{pay_label}: {str(value).replace('_', ' ')}")
                break
    if kind == "internship" and detail.get("paid_unpaid"):
        out.append(f"Compensation: {str(detail['paid_unpaid']).replace('_', ' ')}")
    if detail.get("openings") not in (None, ""):
        out.append(f"Openings: {detail['openings']}")
    return out


def _prizes(row: dict) -> str:
    names = []
    for prize in row.get("prizes") or []:
        if not isinstance(prize, dict):
            continue
        name = prize.get("title") or prize.get("name") or prize.get("prize")
        amount = prize.get("amount") or prize.get("cash_prize") or prize.get("cash")
        text = str(name or "").strip()
        if amount not in (None, ""):
            text = f"{text} {amount}".strip()
        if text and text not in names:
            names.append(text)
    return ", ".join(names[:6])


def normalize(row: dict, feed: str) -> PostIn | None:
    if row.get("visibility") not in (None, "public") or not row.get("id") or not row.get("title"):
        return None
    kind = _kind(row, feed)
    if kind is None:
        return None
    organisation = row.get("organisation") if isinstance(row.get("organisation"), dict) else {}
    author = str(organisation.get("name") or "Unstop").strip() or "Unstop"
    author_path = organisation.get("public_url")
    author_url = urljoin(BASE, author_path) if isinstance(author_path, str) and author_path else None
    registration = row.get("regnRequirements") if isinstance(row.get("regnRequirements"), dict) else {}
    end = iso(registration.get("end_regn_dt")) or iso(row.get("end_date"))
    registration_opens = iso(registration.get("start_regn_dt"))
    updated = iso(row.get("updated_at"))
    team_min, team_max = registration.get("min_team_size"), registration.get("max_team_size")
    team = f"{team_min} to {team_max}" if team_min and team_max and team_min != team_max else (f"up to {team_max}" if team_max not in (None, 1) else None)
    skills = _names(row.get("required_skills"), limit=10)
    eligible = _names([f for f in row.get("filters") or [] if isinstance(f, dict) and f.get("type") == "eligible"], limit=8)
    prizes = _prizes(row)
    subtype = str(row.get("subtype") or "").replace("_", " ").strip()
    location = _location(row, kind)
    close_label = "Application closes" if kind in {"job", "internship"} else "Registration closes"
    open_label = "Application opens" if kind in {"job", "internship"} else "Registration opens"
    lines = [
        str(row["title"]).strip(),
        f"Type: {kind.replace('_', ' ').title()}" + (f" ({subtype})" if subtype and subtype not in {kind, str(row.get("type") or "")} else ""),
        f"Organization: {author}",
        f"Location: {location}" if location else None,
        f"{close_label}: {end}" if end else None,
        f"{open_label}: {registration_opens}" if registration_opens else None,
        f"Team size: {team}" if team else None,
        f"Updated: {updated}" if updated else None,
        f"Required skills: {', '.join(skills)}" if skills else None,
        f"Eligibility: {', '.join(eligible)}" if eligible else None,
        f"Prizes: {prizes}" if prizes else None,
        *_job_lines(row, kind),
    ]
    path = row.get("seo_url") or row.get("public_url")
    return PostIn(
        source="unstop",
        native_id=str(row["id"]),
        kind=kind,
        author=author,
        author_url=author_url,
        text=lines_text(lines, html_text(row.get("details"))),
        url=urljoin(BASE, path) if isinstance(path, str) and path else None,
        posted_at=parse_dt(row.get("updated_at")) or parse_dt(row.get("approved_date")) or parse_dt(row.get("end_date")),
        extractor_version="unstop-public-1",
    )


async def _page(client: httpx.AsyncClient, feed: str, page: int) -> dict:
    params = {"opportunity": feed, "page": page, "per_page": PAGE_SIZE, "oppstatus": "open", "sort": "latest"}
    response = await send_with_retries(lambda: client.get(ENDPOINT, params=params), "Unstop")
    if response.status_code != 200:
        raise FetchError(f"Unstop request failed (HTTP {response.status_code}).")
    try:
        payload = response.json().get("data")
    except (ValueError, AttributeError):
        raise FetchError("Unstop returned invalid JSON.") from None
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise FetchError("Unstop returned an unexpected response.")
    return payload


def parse_approved(value) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d %H:%M:%S GMT%z")
    except ValueError:
        return parse_dt(value)


def _latest_approved(rows: list[dict], current: datetime | None) -> datetime | None:
    latest = current
    for row in rows:
        approved = parse_approved(row.get("approved_date"))
        if approved and (latest is None or approved > latest):
            latest = approved
    return latest


async def fetch(client: httpx.AsyncClient, settings: OpportunitySettings, state: dict) -> FetchResult:
    del settings
    found: dict[str, PostIn] = {}
    pages = 0
    truncated = False
    next_state = dict(state)
    now = datetime.now(UTC)
    for feed in FEEDS:
        old = state.get(feed) if isinstance(state.get(feed), dict) else {}
        last_full = parse_dt(old.get("full_scan_at"))
        full_scan = last_full is None or now - last_full >= FULL_SCAN_AFTER
        watermark = None if full_scan else parse_approved(old.get("approved_at"))
        newest = parse_approved(old.get("approved_at"))
        completed = False
        for page in range(1, MAX_PAGES + 1):
            payload = await _page(client, feed, page)
            pages += 1
            rows = [row for row in payload["data"] if isinstance(row, dict)]
            stop = False
            for row in rows:
                approved = parse_approved(row.get("approved_date"))
                if watermark and approved and approved < watermark:
                    stop = True
                    break
                try:
                    post = normalize(row, feed)
                except ValidationError:
                    post = None
                if post:
                    found[post.native_id] = post
            newest = _latest_approved(rows, newest)
            last_page = payload.get("last_page")
            if stop or not rows or (isinstance(last_page, int) and page >= last_page):
                completed = True
                break
            await asyncio.sleep(DELAY_SECONDS)
        if completed and newest:
            entry = {"approved_at": newest.isoformat(), "full_scan_at": old.get("full_scan_at")}
            if full_scan:
                entry["full_scan_at"] = now.isoformat()
            next_state[feed] = entry
        elif not completed:
            truncated = True
    return FetchResult(posts=list(found.values()), state=next_state, pages=pages, truncated=truncated)
