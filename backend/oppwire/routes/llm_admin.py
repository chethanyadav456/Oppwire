from __future__ import annotations

import asyncio
import time
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import get_db, require_admin
from ..llm.base import PostView, ProviderError, UserPrefs
from ..llm.registry import LLMSettings, build_provider
from ..llm.secrets_store import KEYED_PROVIDERS, SecretStore, SecretStoreError
from ..llm.worker import load_settings, reclassify, save_settings
from ..media.settings import reopen_skipped

router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])


class SecretIn(BaseModel):
    api_key: str = Field(min_length=1, max_length=512)


def _secrets(request: Request) -> SecretStore:
    return request.app.state.secrets


def _view(request: Request, db: Session) -> dict:
    s = _secrets(request)
    return {"settings": load_settings(db), "has_key": {p: s.has(p) for p in KEYED_PROVIDERS},  # booleans only, never the key
            "worker": request.app.state.worker.status()}


@router.get("/settings/llm")
def get_llm_settings(request: Request, db: Session = Depends(get_db)):
    return _view(request, db)


@router.put("/settings/llm")
def put_llm_settings(body: LLMSettings, request: Request, db: Session = Depends(get_db)):
    if body.prefs.avoid != load_settings(db).prefs.avoid:  # media reading skips on these words
        reopen_skipped(db)
    save_settings(db, body)
    request.app.state.worker.paused_until = 0  # a settings change should take effect now, not after a backoff
    request.app.state.media_worker.paused_until = 0
    request.app.state.media_worker.retry_at.clear()
    request.app.state.media_worker.vision.clear()  # the new configuration may read images differently
    return _view(request, db)


def _check_provider(provider: str) -> None:
    if provider not in KEYED_PROVIDERS:
        raise HTTPException(404, f"provider has no API key (keyed providers: {', '.join(KEYED_PROVIDERS)})")


@router.put("/secrets/{provider}", status_code=204)
def put_secret(provider: str, body: SecretIn, request: Request):
    _check_provider(provider)
    try:
        _secrets(request).set(provider, body.api_key)
    except SecretStoreError as e:
        raise HTTPException(503, str(e)) from None
    # A new key should be tried now, not after the backoff a missing or wrong key started
    worker, media = request.app.state.worker, request.app.state.media_worker
    worker.paused_until, worker.rl_streak = 0, 0
    media.paused_until = 0
    media.deferred.clear()
    media.retry_at.clear()
    media.vision.clear()


@router.delete("/secrets/{provider}", status_code=204)
def delete_secret(provider: str, request: Request):
    _check_provider(provider)
    try:
        _secrets(request).delete(provider)
    except SecretStoreError as e:
        raise HTTPException(503, str(e)) from None


_TEST_POSTS = [
    PostView(id="test-1", source="x", author="demo", text="We're hiring a Rust engineer! Apply by 2026-03-01. Remote OK."),
    PostView(id="test-2", source="x", author="demo", text="GIVEAWAY!! Follow me and like for a chance to win. Use code SAVE20."),
]


@router.post("/llm/test")
async def test_llm(request: Request, db: Session = Depends(get_db)):
    s = load_settings(db)
    try:
        provider = await asyncio.to_thread(build_provider, s, _secrets(request))
    except ProviderError as e:
        return {"health": {"provider": s.provider, "ok": False, "message": str(e)}, "test": {"ran": False}}
    health = await provider.health()
    if not health.ok or s.provider == "off":
        return {"health": health, "test": {"ran": False}}
    t0 = time.perf_counter()
    try:
        results = await provider.classify_batch(_TEST_POSTS, UserPrefs())
        test = {"ran": True, "ok": bool(results), "results": results, "error": None if results else "provider returned no results"}
    except ProviderError as e:
        test = {"ran": True, "ok": False, "results": [], "error": str(e)}
    except Exception as e:  # noqa: BLE001 - the test endpoint reports failures instead of erroring itself
        test = {"ran": True, "ok": False, "results": [], "error": f"unexpected error ({type(e).__name__})"}
    return {"health": health, "test": test | {"latency_ms": round((time.perf_counter() - t0) * 1000)}}


@router.post("/llm/reclassify")
def reclassify_posts(since: datetime | None = None, db: Session = Depends(get_db)):
    if since and since.tzinfo is None:
        since = since.replace(tzinfo=UTC)
    return {"reset": reclassify(db, since)}


@router.post("/posts/{post_id}/reclassify")
def reclassify_post(post_id: str, db: Session = Depends(get_db)):
    if not reclassify(db, None, post_id):
        raise HTTPException(404, "post not found")
    return {"reset": 1}
