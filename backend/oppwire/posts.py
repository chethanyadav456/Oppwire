"""Shared post upsert logic for the extension endpoint and backend collectors."""
from __future__ import annotations

from urllib.parse import urlsplit

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import utcnow
from .models import Embedding, Post
from .schemas import PostIn


def _image_paths(media: list[dict]) -> set[str]:
    return {urlsplit(m["url"]).path for m in media if m["type"] == "image"}  # the query is a signature that changes


def apply_post(row: Post, p: PostIn) -> bool:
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
    row.kind = p.kind
    return stale


def upsert_posts(db: Session, posts: list[PostIn]) -> tuple[int, int, list[str]]:
    """Returns (new rows, duplicate or updated rows, posts whose media text went stale)."""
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
        if apply_post(row, p):
            stale.append(pid)
    return len(unique) - len(existing), len(posts) - len(unique) + len(existing), stale


def upsert_posts_chunked(db: Session, posts: list[PostIn], chunk_size: int = 200) -> tuple[int, int, list[str]]:
    """Batch large collector results without exceeding SQLite's bound-parameter limit."""
    accepted = duplicates = 0
    stale: list[str] = []
    for start in range(0, len(posts), chunk_size):
        a, d, s = upsert_posts(db, posts[start:start + chunk_size])
        accepted += a
        duplicates += d
        stale.extend(s)
    return accepted, duplicates, stale
