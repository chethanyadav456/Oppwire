"""Background classification. Pass 1 (always): in-house classifier. Pass 2 (if a provider is on): gated LLM batches.

Idempotent: a post is only offered to the LLM while its current classification is the built-in one, so re-running
never double-classifies. Failures are recorded as non-current error rows and capped at MAX_ATTEMPTS per post.
"""
from __future__ import annotations

import asyncio
import logging
import time
from collections import deque
from datetime import UTC, datetime

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.orm import Session, aliased

from ..db import utcnow
from ..models import Classification, Embedding, Post, Setting
from ..schemas import ClassificationOut
from .base import (
    MAX_POST_CHARS,
    NotAuthenticated,
    NotConfigured,
    PostView,
    ProviderError,
    RateLimited,
    UserPrefs,
)
from .builtin import classify_builtin
from .registry import LLMSettings, build_provider
from .secrets_store import SecretStore

log = logging.getLogger("oppwire.llm")
MAX_ATTEMPTS = 2
POLL_SECONDS = 5
BUILTIN_CHUNK = 500
VIDEO_TAIL = 1000  # a long transcript keeps its end: a deadline is often announced late


def load_settings(db: Session) -> LLMSettings:
    row = db.get(Setting, "llm")
    return LLMSettings.model_validate(row.value) if row else LLMSettings()


def save_settings(db: Session, s: LLMSettings) -> None:
    value = s.model_dump(mode="json")
    row = db.get(Setting, "llm")
    if row:
        row.value = value
    else:
        db.add(Setting(key="llm", value=value))
    db.commit()


def _keep_ends(text: str, limit: int, tail: int = VIDEO_TAIL) -> str:
    """Cut text to limit chars but keep its end, so a deadline mentioned late survives."""
    if len(text) <= limit:
        return text
    if limit <= 0:
        return ""
    tail = min(tail, limit // 2)
    if tail <= 0:
        return text[:limit]
    return text[:limit - tail - 1] + "…" + text[-tail:]


def _view(p: Post) -> PostView:
    text = p.text
    if p.media_text or p.video_text:  # the caption is cut so that a long one cannot push this text past what providers are sent
        image = f"\n[From image]\n{p.media_text}" if p.media_text else ""
        video = f"\n[From video]\n{p.video_text}" if p.video_text else ""
        head = p.text[:min(2000, MAX_POST_CHARS - len(image) - min(len(video), 1000))]
        video = _keep_ends(video, MAX_POST_CHARS - len(head) - len(image))
        text = (head + image + video)[:MAX_POST_CHARS]
    return PostView(id=p.id, source=p.source, author=p.author, text=text, posted_at=p.posted_at, kind=p.kind)


def write_classification(db: Session, post_id: str, c: ClassificationOut, provider: str, model: str | None) -> None:
    db.execute(update(Classification).where(Classification.post_id == post_id, Classification.is_current.is_(True)).values(is_current=False))
    deadline = c.deadline if c.deadline is None or c.deadline.tzinfo else c.deadline.replace(tzinfo=UTC)
    db.add(Classification(post_id=post_id, provider=provider, model=model, summary=c.summary, category=c.category, priority=c.priority,
                          deadline=deadline, tags=c.tags, confidence=c.confidence, created_at=utcnow(), is_current=True))


def write_error(db: Session, post_id: str, provider: str, model: str | None, message: str) -> None:
    db.add(Classification(post_id=post_id, provider=provider, model=model, summary="", category="noise", priority=1, tags=[],
                          confidence=0.0, created_at=utcnow(), error=message[:500], is_current=False))


def builtin_pass(db: Session, prefs: UserPrefs, limit: int = BUILTIN_CHUNK) -> int:
    rows = db.scalars(
        select(Post).outerjoin(Classification, and_(Classification.post_id == Post.id, Classification.is_current.is_(True)))
        .where(Classification.id.is_(None)).limit(limit)).all()
    for p in rows:
        write_classification(db, p.id, classify_builtin(_view(p), prefs), "builtin", None)
    db.commit()
    return len(rows)


def select_batch(db: Session, s: LLMSettings) -> list[Post]:
    """Gate: only posts the built-in classifier rated important (priority >= T) or was unsure about (confidence < T),
    plus posts the provider judged before their image text was read."""
    cur, err = Classification, aliased(Classification)
    # Row IDs preserve insertion order even when the clock repeats or moves backward.
    attempts = (select(func.count()).select_from(err)
                .where(err.post_id == Post.id, err.is_current.is_(False), err.error.is_not(None), err.provider == s.provider,
                       err.id > cur.id)
                .correlate(Post, cur).scalar_subquery())
    seen = aliased(Classification)
    judged = (select(seen.id).where(seen.post_id == Post.id, seen.provider != "builtin", seen.error.is_(None))
              .correlate(Post).exists())
    reread = and_(or_(Post.media_text != "", Post.video_text != ""), judged)  # otherwise the built-in result would silently replace the provider's
    stmt = (select(Post).join(cur, and_(cur.post_id == Post.id, cur.is_current.is_(True)))
            .where(cur.provider == "builtin", or_(cur.priority >= s.priority_threshold, cur.confidence < s.confidence_threshold, reread),
                   attempts < MAX_ATTEMPTS)
            .order_by(cur.priority.desc(), Post.ingested_at).limit(s.batch_size))
    return list(db.scalars(stmt))


def reclassify(db: Session, since: datetime | None, post_id: str | None = None) -> int:
    """Re-run the built-in classifier (which also re-opens the LLM gate and resets attempt counts)."""
    prefs = load_settings(db).prefs
    stmt = select(Post)
    if since:
        stmt = stmt.where(Post.ingested_at >= since)
    if post_id:
        stmt = stmt.where(Post.id == post_id)
    posts = db.scalars(stmt).all()
    db.execute(delete(Embedding).where(Embedding.post_id.in_(stmt.with_only_columns(Post.id))))  # the text may have changed
    for p in posts:
        write_classification(db, p.id, classify_builtin(_view(p), prefs), "builtin", None)
    db.commit()
    return len(posts)


class Worker:
    def __init__(self, session_factory, secrets: SecretStore, clock=time.monotonic, build=build_provider, learner=None):
        self.sf, self.secrets, self.clock, self.build = session_factory, secrets, clock, build
        self.learner = learner
        self.calls: deque[float] = deque()
        self.paused_until = 0.0
        self.rl_streak = 0
        self.last_error: str | None = None
        self.last_run_at: datetime | None = None
        self.classified_total = 0

    def status(self) -> dict:
        self._prune()
        return {"last_run_at": self.last_run_at, "last_error": self.last_error, "classified_total": self.classified_total,
                "batches_last_hour": len(self.calls), "paused_for_seconds": max(0, round(self.paused_until - self.clock()))}

    def _prune(self) -> None:
        while self.calls and self.calls[0] <= self.clock() - 3600:
            self.calls.popleft()

    def _pause(self, seconds: float) -> None:
        self.paused_until = self.clock() + seconds

    def _db(self, fn, *args):
        def run():
            with self.sf() as db:
                return fn(db, *args)
        return asyncio.to_thread(run)

    @staticmethod
    def _unchanged(db: Session, batch: list[PostView]) -> list[PostView]:
        """Drops posts that gained image text or new content while the provider was thinking; they are sent again."""
        return [v for v in batch if (p := db.get(Post, v.id)) is not None and _view(p) == v]

    async def run_once(self) -> dict:
        stats = {"builtin": 0, "batch": 0, "classified": 0, "errors": 0, "skipped": None}
        self.last_run_at = utcnow()
        s = await self._db(load_settings)
        stats["builtin"] = await self._db(builtin_pass, s.prefs)
        if self.learner:  # before the gate, so the provider is chosen on the model's confidence
            try:
                await self._db(self.learner.step, s.prefs)
            except Exception as e:  # noqa: BLE001 - a failing classification step skips this pass, it never kills the worker
                log.error("learner failed", extra={"event": "learner_error", "error": type(e).__name__})
        if s.provider == "off":
            return stats
        if self.clock() < self.paused_until:
            return stats | {"skipped": "paused"}
        self._prune()
        if s.max_batches_per_hour and len(self.calls) >= s.max_batches_per_hour:
            return stats | {"skipped": "hourly_limit"}
        batch = await self._db(lambda db, s: [_view(p) for p in select_batch(db, s)], s)
        if not batch:
            return stats
        stats["batch"] = len(batch)
        try:
            provider = await asyncio.to_thread(self.build, s, self.secrets)  # keychain access may block
        except ProviderError as e:
            self.last_error = str(e)
            self._pause(300)
            return stats | {"skipped": "not_configured"}
        self.calls.append(self.clock())
        model = getattr(provider, "model", None)
        try:
            results = await provider.classify_batch(batch, s.prefs)
        except RateLimited as e:
            self.rl_streak += 1
            self.last_error = str(e)
            self._pause(max(e.retry_after or 0, min(3600, 60 * 2 ** self.rl_streak)))
            return stats | {"skipped": "rate_limited"}
        except (NotAuthenticated, NotConfigured) as e:
            self.last_error = str(e)
            self._pause(300)
            return stats | {"skipped": "auth"}
        except ProviderError as e:
            return await self._fail(stats, batch, s, model, str(e))
        except Exception as e:  # never let one bad batch kill the loop  # noqa: BLE001 - one bad post must not lose the rest of the batch
            return await self._fail(stats, batch, s, model, f"unexpected error ({type(e).__name__})")
        self.rl_streak, self.last_error = 0, None
        got = {r.id: r for r in results}

        def save(db):
            for v in self._unchanged(db, batch):
                if v.id in got:
                    result = got[v.id]
                    if v.kind:
                        # Listings keep their canonical titles as display summaries even when a provider ranks them.
                        title = next((line.strip() for line in v.text.splitlines() if line.strip()), "")
                        if title:
                            result = result.model_copy(update={"summary": title[:500]})
                    write_classification(db, v.id, result, s.provider, model)
                else:
                    write_error(db, v.id, s.provider, model, "provider returned no result for this post")
            db.commit()

        await self._db(save)
        stats["classified"], stats["errors"] = len(got), len(batch) - len(got)  # what the provider returned
        self.classified_total += len(got)
        log.info("llm batch", extra={"event": "llm_batch", "provider": s.provider, "model": model, "count": len(got)})
        return stats

    async def _fail(self, stats: dict, batch: list[PostView], s: LLMSettings, model: str | None, message: str) -> dict:
        self.last_error = message

        def save(db):
            for v in self._unchanged(db, batch):
                write_error(db, v.id, s.provider, model, message)
            db.commit()

        await self._db(save)
        log.warning("llm batch failed", extra={"event": "llm_batch_failed", "provider": s.provider, "count": len(batch), "error": message[:120]})
        return stats | {"errors": len(batch)}

    async def run_forever(self) -> None:
        while True:
            try:
                did = (await self.run_once())["batch"] > 0
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 - a failing pass is logged, never fatal
                log.error("worker iteration failed", extra={"event": "worker_error", "error": type(e).__name__})
                did = False
            await asyncio.sleep(1 if did else POLL_SECONDS)
