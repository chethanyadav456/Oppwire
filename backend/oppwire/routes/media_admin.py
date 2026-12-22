from __future__ import annotations

from importlib.util import find_spec

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from ..deps import get_db, require_admin
from ..llm.worker import load_settings
from ..media.settings import MediaSettings, load_media_settings, save_media_settings
from ..media.tesseract import find_tesseract

router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])
_VISION = {"anthropic", "openai_compat", "gemini", "openrouter", "ollama"}  # providers with read_image


def _view(request: Request, db: Session) -> dict:
    return {"settings": load_media_settings(db), "tools": {"tesseract": find_tesseract() is not None, "yt_dlp": find_spec("yt_dlp") is not None,
                      "whisper": find_spec("faster_whisper") is not None},
            "ai_reading": load_settings(db).provider in _VISION, "last_error": request.app.state.media_worker.status()["last_error"],
            "last_video_error": request.app.state.video_worker.status()["last_error"]}


@router.get("/settings/media")
def get_media_settings(request: Request, db: Session = Depends(get_db)):
    return _view(request, db)


@router.put("/settings/media")
def put_media_settings(body: MediaSettings, request: Request, db: Session = Depends(get_db)):
    save_media_settings(db, body)
    request.app.state.media_worker.paused_until = 0  # a settings change should take effect now
    request.app.state.video_worker.deferred.clear()
    request.app.state.media_worker.deferred.clear()
    request.app.state.media_worker.retry_at.clear()
    request.app.state.media_worker.vision.clear()
    return _view(request, db)
