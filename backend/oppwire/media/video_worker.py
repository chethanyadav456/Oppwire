"""Reads the text of post videos, then has the post classified again with it.

Runs beside the image loop so a long transcription never holds up images. A post "waits" (no attempt used) when the
platform or the speech model is unavailable, and "fails" after MAX_ATTEMPTS.
"""
from __future__ import annotations

import asyncio
import logging
import threading
import time

from sqlalchemy import and_, select

from ..db import utcnow
from ..llm.worker import load_settings, reclassify
from ..models import Classification, Post
from .fetch import MediaError
from .settings import MediaSettings, load_media_settings
from .video import LoginRequired, Skip, Unavailable, read_video
from .worker import (
    BATCH,
    MAX_AGE,
    MAX_ATTEMPTS,
    PAUSE_SECONDS,
    POLL_SECONDS,
    WAIT_SECONDS,
    is_spam,
)

log = logging.getLogger("oppwire.media")
MAX_VIDEO_TEXT = 8000


class VideoWorker:
    def __init__(self, session_factory, read=read_video, clock=time.monotonic):
        self.sf, self.read, self.clock = session_factory, read, clock
        self.deferred: dict[str, float] = {}  # post id -> when to try it again
        self.last_error: str | None = None
        self.waiting = False
        self.stop = threading.Event()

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
        self.waiting = False
        if not (media.captions or media.speech):
            self.last_error = None
            return 0
        self.deferred = {k: v for k, v in self.deferred.items() if v > self.clock()}
        finished, error = 0, None
        for post in await self._db(self._candidates, media, set(self.deferred)):
            if is_spam(post, media, llm):
                await self._db(self._save, post.id, "skipped")
                finished += 1
                continue
            try:
                text, source = await self._read(post.url, media)
            except Skip as e:
                await self._db(self._save, post.id, "skipped", None, None, str(e))
            except Unavailable as e:
                self.deferred[post.id] = self.clock() + PAUSE_SECONDS
                error, self.waiting = str(e), True
                break
            except Exception as e:  # one odd post must not stall the queue  # noqa: BLE001 - a failing read skips this post, it never kills the worker
                error = str(e) if isinstance(e, MediaError) else f"unexpected error ({type(e).__name__})"
                finished += await self._db(self._fail, post.id, error)
                continue
            else:
                if source:
                    await self._db(self._save, post.id, "done", text[:MAX_VIDEO_TEXT], source)
                else:  # no captions and speech is off: turning speech on reopens it
                    await self._db(self._save, post.id, "skipped")
            finished += 1
        self.last_error = error
        return finished

    async def _read(self, url: str, media: MediaSettings) -> tuple[str, str | None]:
        args = (url, media.captions, media.speech)
        try:
            return await asyncio.to_thread(self.read, *args, None, self.stop)
        except LoginRequired:
            if media.cookie_browser == "none":
                raise
            return await asyncio.to_thread(self.read, *args, media.cookie_browser, self.stop)

    @staticmethod
    def _candidates(db, media: MediaSettings, exclude: set[str]) -> list[Post]:
        stmt = (select(Post)
                .join(Classification, and_(Classification.post_id == Post.id, Classification.is_current.is_(True)))
                .where(Post.video_status.is_(None), Post.url.is_not(None), Post.ingested_at >= utcnow() - MAX_AGE)
                .order_by(Post.ingested_at.desc()))
        out = []
        for p in db.scalars(stmt):
            # Captions exist only for YouTube; every other video needs speech.
            wanted = p.source == "youtube" or (media.speech and any(m.get("type") == "video" for m in p.media or []))
            if wanted and p.id not in exclude:
                out.append(p)
                if len(out) == BATCH:
                    break
        return out

    @staticmethod
    def _save(db, post_id: str, status: str, text: str | None = None, source: str | None = None, note: str | None = None) -> None:
        post = db.get(Post, post_id)
        if post is None:
            return
        post.video_status, post.video_text, post.video_source, post.video_error = status, text, source, note
        if text:
            reclassify(db, None, post_id)  # commits the text and the new classification together
        else:
            db.commit()

    @staticmethod
    def _fail(db, post_id: str, message: str) -> int:
        """Returns 1 when the post has used its last attempt."""
        post = db.get(Post, post_id)
        if post is None:
            return 0
        post.video_attempts += 1
        post.video_error = message[:500]
        if post.video_attempts >= MAX_ATTEMPTS:
            post.video_status = "failed"
        db.commit()
        log.warning("video read failed", extra={"event": "video_failed", "attempts": post.video_attempts, "error": message[:120]})
        return int(post.video_status == "failed")

    async def run_forever(self) -> None:
        try:
            while True:
                try:
                    did = await self.run_once() > 0
                except asyncio.CancelledError:
                    raise
                except Exception as e:  # noqa: BLE001 - one bad video must not stop the rest of the queue
                    log.error("video iteration failed", extra={"event": "video_error", "error": type(e).__name__})
                    did = False
                await asyncio.sleep(1 if did else WAIT_SECONDS if self.waiting else POLL_SECONDS)
        finally:
            self.stop.set()  # a download or transcription running in a thread cannot be cancelled, only asked to end
