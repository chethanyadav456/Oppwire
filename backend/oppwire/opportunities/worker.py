"""Scheduled collection from public opportunity sites."""
from __future__ import annotations

import asyncio
import logging
import random
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

import httpx

from ..llm.worker import reclassify
from ..models import Setting
from ..posts import upsert_posts_chunked
from . import devfolio, luma, unstop
from .normalize import FetchError, FetchResult
from .settings import (
    STATE_KEY,
    OpportunitySettings,
    load_opportunity_settings,
    load_opportunity_state,
)

log = logging.getLogger("oppwire.opportunities")
USER_AGENT = "Oppwire/0.1 (+https://github.com/chethanyadav456/oppwire; local opportunity indexer)"
POLL_SECONDS = 60
START_DELAY_SECONDS = 30
JITTER_SECONDS = 15 * 60

Adapter = Callable[[httpx.AsyncClient, OpportunitySettings, dict], Awaitable[FetchResult]]
ADAPTERS: dict[str, Adapter] = {"devfolio": devfolio.fetch, "unstop": unstop.fetch, "luma": luma.fetch}


def _iso_timestamp(value: float | None) -> str | None:
    return datetime.fromtimestamp(value, UTC).isoformat() if value else None


def _source_status() -> dict:
    return {
        "running": False,
        "last_started_at": None,
        "last_finished_at": None,
        "last_error": None,
        "seen": 0,
        "accepted": 0,
        "updated": 0,
        "pages": 0,
        "truncated": False,
        "duration_ms": 0,
    }


def default_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=30, follow_redirects=True, headers={"User-Agent": USER_AGENT})


class OpportunityWorker:
    def __init__(self, session_factory, client_factory=default_client, adapters: dict[str, Adapter] | None = None):
        self.sf = session_factory
        self.client_factory = client_factory
        self.adapters = adapters or ADAPTERS
        self._lock = asyncio.Lock()
        self._tasks: set[asyncio.Task] = set()
        self.next_run_at = time.time() + START_DELAY_SECONDS
        self.sources = {name: _source_status() for name in self.adapters}

    def status(self) -> dict:
        return {
            "running": self._lock.locked(),
            "next_run_at": _iso_timestamp(self.next_run_at),
            "sources": {name: value.copy() for name, value in self.sources.items()},
        }

    def reset_schedule(self) -> None:
        self.next_run_at = min(self.next_run_at, time.time() + 5)

    def _schedule_next(self, settings: OpportunitySettings) -> None:
        jitter = random.uniform(-JITTER_SECONDS, JITTER_SECONDS)
        self.next_run_at = time.time() + max(3600, settings.interval_hours * 3600 + jitter)

    def _db(self, fn, *args):
        def run():
            with self.sf() as db:
                return fn(db, *args)
        return asyncio.to_thread(run)

    @staticmethod
    def _save_result(db, source: str, result: FetchResult) -> tuple[int, int, list[str]]:
        accepted, updated, stale = upsert_posts_chunked(db, result.posts)
        state = load_opportunity_state(db)
        state[source] = result.state
        row = db.get(Setting, STATE_KEY)
        if row:
            row.value = state
        else:
            db.add(Setting(key=STATE_KEY, value=state))
        db.commit()
        return accepted, updated, stale

    def request_sync(self, source: str | None = None) -> bool:
        """Starts a manual sync in the background and keeps a strong task reference."""
        if self._lock.locked() or any(not task.done() for task in tuple(self._tasks)):
            return False
        task = asyncio.create_task(self.sync(source))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return True

    async def sync(self, source: str | None = None) -> dict:
        """Runs one collection pass. Disabled sources are skipped even for manual syncs."""
        if self._lock.locked():
            return {"started": False, "reason": "already running"}
        async with self._lock:
            return await self._sync(source)

    async def _sync(self, source: str | None) -> dict:
        settings, state = await self._db(lambda db: (load_opportunity_settings(db), load_opportunity_state(db)))
        self._schedule_next(settings)
        if not settings.enabled:
            return {"started": True, "skipped": True, "reason": "opportunity collection is disabled"}
        names = [source] if source else list(self.adapters)
        unknown = [name for name in names if name not in self.adapters]
        if unknown:
            return {"started": False, "reason": f"unknown source {unknown[0]}"}
        results = {}
        async with self.client_factory() as client:
            for name in names:
                enabled = getattr(settings, name).enabled
                if not enabled:
                    results[name] = {"skipped": True}
                    continue
                adapter = self.adapters[name]
                status = self.sources[name]
                status.update({"running": True, "last_started_at": datetime.now(UTC).isoformat(), "last_error": None})
                started = time.perf_counter()
                try:
                    result = await adapter(client, settings, dict(state.get(name) or {}))
                    accepted, updated, stale = await self._db(self._save_result, name, result)
                    if stale:
                        await self._db(lambda db, ids: [reclassify(db, None, pid) for pid in ids], stale)
                    status.update({
                        "last_error": None,
                        "seen": len(result.posts),
                        "accepted": accepted,
                        "updated": updated,
                        "pages": result.pages,
                        "truncated": result.truncated,
                    })
                    results[name] = {"seen": len(result.posts), "accepted": accepted, "updated": updated}
                except Exception as e:  # one source must not block the others  # noqa: BLE001 - collector errors are shown as source status
                    message = str(e) if isinstance(e, FetchError) else f"unexpected error ({type(e).__name__})"
                    status["last_error"] = message
                    results[name] = {"error": message}
                    log.warning("opportunity sync failed", extra={"event": "opportunity_sync_failed", "source": name, "error": message})
                finally:
                    status.update({
                        "running": False,
                        "last_finished_at": datetime.now(UTC).isoformat(),
                        "duration_ms": round((time.perf_counter() - started) * 1000),
                    })
        return {"started": True, "skipped": False, "results": results}

    async def run_forever(self) -> None:
        while True:
            try:
                if time.time() >= self.next_run_at:
                    await self.sync()
                await asyncio.sleep(POLL_SECONDS)
            except asyncio.CancelledError:
                for task in self._tasks:
                    task.cancel()
                if self._tasks:
                    await asyncio.gather(*self._tasks, return_exceptions=True)
                raise
            except Exception as e:  # the collection loop must stay alive  # noqa: BLE001
                log.warning("opportunity loop error", extra={"event": "opportunity_loop_error", "error": type(e).__name__})
                self.next_run_at = time.time() + 300
                await asyncio.sleep(POLL_SECONDS)
