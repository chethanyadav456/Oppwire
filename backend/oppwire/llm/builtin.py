"""In-house classifier. Always runs first; cheap, offline, deterministic. The LLM only sees what it is unsure about
or what looks important (see worker gating)."""
from __future__ import annotations

import logging
import re
from datetime import UTC, datetime

from ..schemas import ClassificationOut
from .base import PostView, UserPrefs

log = logging.getLogger("oppwire.llm.builtin")

_RX = {
    "opportunity": r"\b(hiring|we.re hiring|job opening|open role|apply (now|by|today)|internship|scholarship|fellowship|grant|bounty|"
                   r"call for (papers|speakers|proposals|submissions)|cfp|hackathon|accelerator|funding|seeking (a|an) )\b",
    "event": r"\b(webinar|meetup|conference|workshop|livestream|live stream|join us|rsvp|register|summit|keynote|ama|office hours)\b",
    "concept": r"\b(how to|deep dive|explained|tutorial|lessons?|a thread|new paper|research shows|introducing|technique|mental model|guide to)\b",
    "news": r"\b(announced?|announces|launch(es|ed)?|releases?d?|raises?|raised|acquires?|acquired|breaking|series [a-d]|now available|shipped)\b",
}
_NOISE = r"\b(giveaway|follow (me|for)|like and subscribe|dm me|use code|% off|promo|sponsored|swipe up|click here)\b"
_URGENT = r"\b(deadline|apply by|closes|closing|last day|limited (seats|spots)|ends (today|tomorrow)|today only|expires)\b"
_ISO_DATE = re.compile(r"\b(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?)(?!\d)")
_MONTHS = {
    alias: number
    for number, month in enumerate(
        ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"], 1
    )
    for alias in (month, month[:3])
}
_MONTH = "|".join(_MONTHS)
_WRITTEN_DATE = re.compile(
    rf"\b(?:(\d{{1,2}})[ \t]+({_MONTH})|({_MONTH})[ \t]+(\d{{1,2}}))\b"
    r"(?:,?[ \t]+(\d{4})\b)?(?!,?[ \t]+\d)",
)
BASE_PRIORITY = {"opportunity": 3, "event": 3, "news": 2, "concept": 2, "noise": 1}
_KIND_CATEGORY = {"job": "opportunity", "internship": "opportunity", "hackathon": "opportunity", "competition": "opportunity", "quiz": "opportunity", "event": "event", "workshop": "event"}


def _written_deadline(text: str, posted_at: datetime | None) -> datetime | None:
    for match in _WRITTEN_DATE.finditer(text):
        first_day, last_month, first_month, last_day, year = match.groups()
        month = _MONTHS[last_month or first_month]
        day = int(first_day or last_day)
        if year:
            resolved_year = int(year)
        elif posted_at:
            # Use the post's calendar date so reclassifying it later gives the same result.
            resolved_year = posted_at.year + int((month, day) < (posted_at.month, posted_at.day))
        else:
            continue
        try:
            return datetime(resolved_year, month, day, tzinfo=UTC)
        except ValueError:
            continue  # Impossible date, e.g. April 31.
    return None


def classify_builtin(post: PostView, prefs: UserPrefs, learned: tuple[str, float] | None = None) -> ClassificationOut:
    """`learned` is (category, probability) from the local model. Avoided words and near-empty posts stay noise."""
    text = post.text.lower()
    hits = {c: len(re.findall(rx, text)) for c, rx in _RX.items()}
    noisy = bool(re.search(_NOISE, text))
    avoided = any(a.lower() in text for a in prefs.avoid if a.strip())

    best = max(hits, key=hits.get)
    structured = _KIND_CATEGORY.get(post.kind or "")
    # Spam phrases are engagement-bait signals in social posts, but they are ordinary words in curated listings:
    # a hackathon legitimately has sponsored tracks and "click here" links. Explicit blocked words still win.
    hard = len(text.strip()) < 15 or (noisy and not structured) or avoided
    if hard:
        category = "noise"
    elif structured:
        category = structured
    elif learned:
        category = learned[0]
    else:
        category = best if hits[best] else "noise"

    if structured and not hard:
        confidence = 0.9
    elif learned and not hard:
        confidence = learned[1]
    elif category == "noise":
        confidence = 0.8 if (noisy or avoided) else (0.5 if len(text.strip()) < 15 else 0.3)  # no signal = unsure, let the LLM look
    else:
        confidence = min(0.9, 0.4 + 0.15 * hits[best])

    if category == "noise":
        priority = 1
    else:
        priority = BASE_PRIORITY[category]
        if re.search(_URGENT, text):
            priority += 1
        if any(i.lower() in text for i in prefs.interests if i.strip()):
            priority += 1
    deadline = None
    if m := _ISO_DATE.search(post.text):
        try:
            raw = m.group(1)
            parsed = datetime.fromisoformat(raw)
            deadline = parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed
        except ValueError:
            log.debug("ignoring unparseable date %r in post %s", m.group(1), post.id)  # no deadline, the LLM may still find one
    if deadline is None and re.search(_URGENT, text):  # a bare "may 12" in prose is not a deadline
        deadline = _written_deadline(text, post.posted_at)
    tags = [i.lower() for i in prefs.interests if i.strip() and i.lower() in text][:5]
    body = post.text
    if post.kind:
        # Listings already have a canonical title on their first line; it scans better than generated prose.
        body = next((line.strip() for line in post.text.splitlines() if line.strip()), post.text)
    summary = re.sub(r"\s+", " ", body).strip()[:200]
    return ClassificationOut(id=post.id, summary=summary, category=category, priority=min(priority, 5),
                             deadline=deadline, tags=tags, confidence=round(confidence, 2))
