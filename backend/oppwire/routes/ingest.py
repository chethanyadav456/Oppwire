from __future__ import annotations

import logging

from urllib.parse import urlsplit

from fastapi import APIRouter, Depends
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import utcnow
from ..deps import get_db, require_extension
from ..llm.worker import reclassify
from ..models import Embedding, PairedExtension, Post
from ..schemas import IngestRequest, IngestResponse, PostIn

log = logging.getLogger("oppwire.ingest")
router = APIRouter()


def _image_paths(media: list[dict]) -> set[str]:
    return {urlsplit(m["url"]).path for m in media if m["type"] == "image"}  # the query is a signature that changes


def _apply(row: Post, p: PostIn) -> bool:
    """Returns True when text read from images the post no longer has was thrown away."""
    media = [m.model_dump() for m in p.media]
    changed = media != row.media
    stale = False
    # A skip depends on the caption and author, a failure on the links, a read on which images there are.
    reopen = ((row.media_status == "skipped" and (changed or (row.author, row.text) != (p.author, p.text)))
              or (row.media_status == "failed" and changed))
    # Only a new image counts: a later scan may have loaded fewer of them.
    if row.media_status == "done" and _image_paths(media) - _image_paths(row.media):
        reopen, stale = True, bool(row.media_text)
    if reopen:
        row.media_status, row.media_text, row.media_error, row.media_attempts = None, None, None, 0
    # The video is fetched from the post's url, so a new url reopens it too; a skip also depends on the media now there.
    url_changed = row.url != p.url
    if ((row.video_status == "skipped" and (changed or url_changed or (row.author, row.text) != (p.author, p.text)))
            or (row.video_status == "failed" and (changed or url_changed))):
        row.video_status, row.video_error, row.video_attempts = None, None, 0
    row.author, row.author_url, row.text, row.media = p.author, p.author_url, p.text, media
    row.url, row.posted_at, row.extractor_version = p.url, p.posted_at, p.extractor_version
    return stale


def _upsert(db: Session, posts: list[PostIn]) -> tuple[int, int, list[str]]:
    unique = {p.id: p for p in posts}  # last copy wins within one request
    existing = {r.id: r for r in db.scalars(select(Post).where(Post.id.in_(unique)))}
    now, stale = utcnow(), []
    for pid, p in unique.items():
        row = existing.get(pid)
        if row is None:
            row = Post(id=pid, source=p.source, native_id=p.native_id, seen_at=p.seen_at or now, ingested_at=now)
            db.add(row)
        elif row.text != p.text:  # its vector describes the old caption
            db.execute(delete(Embedding).where(Embedding.post_id == pid))
        if _apply(row, p):
            stale.append(pid)
    return len(unique) - len(existing), len(posts) - len(unique) + len(existing), stale


@router.post("/ingest", response_model=IngestResponse)
def ingest(body: IngestRequest, ext: PairedExtension = Depends(require_extension), db: Session = Depends(get_db)):
    try:
        accepted, dupes, stale = _upsert(db, body.posts)
        db.commit()
    except IntegrityError:  # two flushes raced on the same new id: retry sees it as existing
        db.rollback()
        accepted, dupes, stale = _upsert(db, body.posts)
        db.commit()
    for pid in stale:  # their classification still quotes the old image text
        reclassify(db, None, pid)
    log.info("ingest", extra={"event": "ingest", "extension_id": ext.id, "accepted": accepted, "duplicates": dupes})
    return IngestResponse(accepted=accepted, duplicates=dupes)
