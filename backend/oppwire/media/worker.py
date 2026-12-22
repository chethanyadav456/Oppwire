"""Reads the text in post images, then has the post classified again with it.

A post "waits" (no attempt used) when the reader it needs is unavailable, and "fails" after MAX_ATTEMPTS when its images
cannot be read. A post is left alone for longer after each attempt, so one bad download or refusal cannot burn the budget
in seconds. Nothing is downloaded while the reader is known to be unavailable.
"""
from __future__ import annotations

import asyncio
import base64
import logging
import re
import time
from collections import deque
from datetime import timedelta

from sqlalchemy import and_, select

from ..db import utcnow
from ..llm.base import (
    NotAuthenticated,
    NotConfigured,
    ProviderError,
    ProviderUnavailable,
    RateLimited,
)
from ..llm.registry import LLMSettings, build_provider
from ..llm.secrets_store import SecretStore
from ..llm.worker import load_settings, reclassify
from ..models import Classification, Post
from .fetch import MediaError, fetch_image
from .settings import MediaSettings, load_media_settings
from .tesseract import MIN_CONF, find_tesseract, readable, run_tesseract

log = logging.getLogger("oppwire.media")
MAX_ATTEMPTS = 2
MAX_IMAGES = 4
MAX_AGE = timedelta(days=7)
MAX_TEXT = 2000
BATCH = 5
POLL_SECONDS = 5
PAUSE_SECONDS = 300
WAIT_SECONDS = 60
# A small flat-gray PNG used to tell a vision-incapable model apart from an image it genuinely refused:
# if even this cannot be read, no image would have been. A 400 for a post image is ambiguous between the two.
PROBE_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAATElEQVR42u3PMQ0AAAwDoPpXVlmVsHsJOCB9LgICAgICAgICAgICAgICAgICAgICAgICAgICAg"
    "ICAgICAgICAgICAgICAgIClwE1q4IsRYcZLAAAAABJRU5ErkJggg==")
BLIND = "The selected model cannot read images. Pick a vision-capable model in AI settings."
# Narrower than the classifier's noise list on purpose: skipping here means the image is never looked at.
_PROMO = re.compile(r"\b(giveaway|follow (me|for)|like and subscribe|use code|% off|promo|sponsored)\b")


def is_spam(p: Post, media: MediaSettings, llm: LLMSettings) -> bool:
    text = p.text.lower()
    return (p.author.lower() in {a.lower() for a in media.blocked_authors}
            or any(w.strip().lower() in text for w in llm.prefs.avoid if w.strip())
            or bool(_PROMO.search(text)))


class _Wait(Exception):
    """The reader is unavailable for now."""


def _images(p: Post) -> list[str]:
    return [m["url"] for m in p.media or [] if m.get("type") == "image"][:MAX_IMAGES]


class MediaWorker:
    def __init__(self, session_factory, secrets: SecretStore, fetch=fetch_image, ocr=run_tesseract, find=find_tesseract,
                 build=build_provider, clock=time.monotonic):
        self.sf, self.secrets, self.fetch, self.ocr, self.find, self.build, self.clock = session_factory, secrets, fetch, ocr, find, build, clock
        self.calls: deque[float] = deque()
        self.paused_until = 0.0
        self.pause_reason = ""
        self.last_error: str | None = None
        self.waiting = False
        self.deferred: set[str] = set()  # need the provider; left alone while it cannot be asked
        self.retry_at: dict[str, float] = {}  # post id -> when it may be tried again after a failed attempt
        self.vision: dict[tuple, bool] = {}  # provider key -> can read images, probed once on the first refusal

    def status(self) -> dict:
        return {"last_error": self.last_error}

    def _db(self, fn, *args):
        def run():
            with self.sf() as db:
                return fn(db, *args)
        return asyncio.to_thread(run)

    async def run_once(self) -> int:
        """Returns how many posts were finished (read, failed or skipped)."""
        media, llm = await self._db(lambda db: (load_media_settings(db), load_settings(db)))
        if not media.images:
            self.last_error, self.waiting = None, False
            return 0
        fallback = media.reader == "tesseract_then_ai"
        if not fallback:  # only that reader defers posts
            self.deferred.clear()
        closed = self._limit(media) if fallback else None
        self.retry_at = {k: v for k, v in self.retry_at.items() if v > self.clock()}
        posts = await self._db(self._candidates, set(self.retry_at) | (self.deferred if closed else set()))
        provider, unavailable = await self._provider(media, llm) if posts else (None, None)
        exe = self.find() if posts else None
        finished, error, waiting = 0, closed if self.deferred else None, False
        for post in posts:
            if not _images(post) or is_spam(post, media, llm):
                await self._db(self._save, post.id, "skipped")
                self.deferred.discard(post.id)
                finished += 1
                continue
            if blocked := self._blocked(media, provider, unavailable, exe):
                error, waiting = blocked, True
                break
            texts, failure, defer = [], None, False
            for url in _images(post):
                try:
                    data, mime = await self.fetch(url)
                    texts.append(await self._read(data, mime, media, provider, unavailable, exe))
                except _Wait as e:
                    error = str(e)
                    if fallback:  # only this post needs the provider: carry on with the others
                        defer = True
                    else:
                        waiting = True
                    break
                except (MediaError, ProviderError) as e:
                    failure = str(e)
                except Exception as e:  # one odd post must not stall the queue  # noqa: BLE001 - one bad post must not stop the rest of the batch
                    failure = f"unexpected error ({type(e).__name__})"
            if defer and not any(texts):
                self.deferred.add(post.id)
            elif texts:  # keep what was read, even if the reader ran out part way
                await self._db(self._save, post.id, "done", "\n".join(t for t in texts if t)[:MAX_TEXT])
                finished += 1
                self.deferred.discard(post.id)
            elif not waiting:
                error = failure
                attempts = await self._db(self._fail, post.id, failure)
                self.deferred.discard(post.id)
                if attempts >= MAX_ATTEMPTS:
                    finished += 1
                elif attempts:  # 0: the post was deleted while its image was being read
                    self.retry_at[post.id] = self.clock() + PAUSE_SECONDS * 2 ** (attempts - 1)
            if waiting:
                break
        self.last_error, self.waiting = error, waiting
        return finished

    async def _provider(self, media: MediaSettings, llm: LLMSettings):
        """(provider that can read images, or None; why a usable one is unavailable, or None)."""
        if media.reader == "tesseract" or llm.provider == "off":
            return None, None
        try:
            provider = await asyncio.to_thread(self.build, llm, self.secrets)  # keychain access may block
        except ProviderError as e:
            return None, str(e)
        return (provider, None) if hasattr(provider, "read_image") else (None, None)

    def _pause(self, reason: str, seconds: float = PAUSE_SECONDS) -> None:
        self.pause_reason, self.paused_until = reason, self.clock() + seconds

    def _limit(self, media: MediaSettings) -> str | None:
        """Why the provider may not be asked right now."""
        if self.clock() < self.paused_until:
            return self.pause_reason
        while self.calls and self.calls[0] <= self.clock() - 3600:
            self.calls.popleft()
        if media.max_ai_images_per_hour and len(self.calls) >= media.max_ai_images_per_hour:
            return "Hourly AI image limit reached."
        return None

    def _blocked(self, media: MediaSettings, provider, unavailable: str | None, exe: str | None) -> str | None:
        """Why no image can be read at all. Checked before downloading."""
        if media.reader == "ai":
            if unavailable:
                return unavailable
            if provider:
                return self._limit(media)
        return None if exe else "Tesseract is not installed."

    async def _read(self, data: bytes, mime: str, media: MediaSettings, provider, unavailable: str | None,
                    exe: str | None) -> str:
        if media.reader == "ai" and provider:
            return await self._ask(provider, data, mime, media)
        text, conf = await self.ocr(data, exe)
        if conf < MIN_CONF:  # mostly guesses, such as a script Tesseract has no data for
            text = ""
        if media.reader == "tesseract_then_ai" and not readable(text, conf):
            if provider:
                try:
                    return await self._ask(provider, data, mime, media) or text
                except (_Wait, ProviderError):
                    if not text:  # nothing to keep, so try again later
                        raise
            elif unavailable and not text:
                self._pause(unavailable)
                raise _Wait(unavailable)
        return text

    async def _ask(self, provider, data: bytes, mime: str, media: MediaSettings) -> str:
        if reason := self._limit(media):
            raise _Wait(reason)
        key = (type(provider).__name__, getattr(provider, "model", None), getattr(provider, "base", None))
        if self.vision.get(key) is False:
            raise _Wait(BLIND)
        self.calls.append(self.clock())
        try:
            return await provider.read_image(data, mime)
        except (RateLimited, NotAuthenticated, NotConfigured, ProviderUnavailable) as e:
            self._pause(str(e), max(getattr(e, "retry_after", None) or 0, PAUSE_SECONDS))
            raise _Wait(str(e)) from None
        except ProviderError:
            # A 4xx is ambiguous: the image was refused, or the model cannot read images at all and
            # rejects every one of them the same way. Probe once per provider configuration to tell them apart.
            verdict = self.vision.get(key)
            if verdict is None:
                verdict = await self._probe(provider)
                if verdict is not None:  # inconclusive probes are not cached: the next refusal probes again
                    self.vision[key] = verdict
            if verdict is False:
                raise _Wait(BLIND) from None
            raise

    async def _probe(self, provider) -> bool | None:
        """One benign read. Only a plain failure proves the model blind; anything transient is inconclusive."""
        self.calls.append(self.clock())
        try:
            await provider.read_image(PROBE_PNG, "image/png")
        except (RateLimited, NotAuthenticated, NotConfigured, ProviderUnavailable):
            return None
        except ProviderError:
            return False
        return True

    @staticmethod
    def _candidates(db, exclude: set[str]) -> list[Post]:
        stmt = (select(Post)
                .join(Classification, and_(Classification.post_id == Post.id, Classification.is_current.is_(True)))
                .where(Post.media_status.is_(None), Post.ingested_at >= utcnow() - MAX_AGE)
                .order_by(Post.ingested_at.desc()))
        # Posts without media are most of the table, so they are filtered here without being marked.
        out = []
        for p in db.scalars(stmt):
            if p.media and p.id not in exclude:
                out.append(p)
                if len(out) == BATCH:
                    break
        return out

    @staticmethod
    def _save(db, post_id: str, status: str, text: str | None = None) -> None:
        post = db.get(Post, post_id)
        if post is None:
            return
        post.media_status, post.media_text, post.media_error = status, text, None
        if text:
            reclassify(db, None, post_id)  # commits the text and the new classification together
        else:
            db.commit()

    @staticmethod
    def _fail(db, post_id: str, message: str | None) -> int:
        """Returns how many attempts the post has used, 0 if it no longer exists."""
        post = db.get(Post, post_id)
        if post is None:
            return 0
        post.media_attempts += 1
        post.media_error = (message or "")[:500]
        if post.media_attempts >= MAX_ATTEMPTS:
            post.media_status = "failed"
        db.commit()
        log.warning("media read failed", extra={"event": "media_failed", "attempts": post.media_attempts, "error": post.media_error[:120]})
        return post.media_attempts

    async def run_forever(self) -> None:
        while True:
            try:
                did = await self.run_once() > 0
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 - a failing pass is logged, never fatal
                log.error("media iteration failed", extra={"event": "media_error", "error": type(e).__name__})
                did = False
            await asyncio.sleep(1 if did else WAIT_SECONDS if self.waiting else POLL_SECONDS)
