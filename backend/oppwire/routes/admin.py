from __future__ import annotations

import base64
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import String, and_, cast, func, or_, select
from sqlalchemy.orm import Session

from ..db import utcnow
from ..deps import get_db, require_admin
from ..llm.builtin import BASE_PRIORITY
from ..models import Classification, Feedback, PairedExtension, Post
from ..schemas import ExtensionOut, FeedbackIn, PostOut, PostPage

router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])


@router.get("/extensions", response_model=list[ExtensionOut])
def list_extensions(db: Session = Depends(get_db)):
    return db.scalars(select(PairedExtension).where(PairedExtension.status == "paired").order_by(PairedExtension.id)).all()


@router.delete("/extensions/{ext_id}", status_code=204)
def unpair_extension(ext_id: int, db: Session = Depends(get_db)):
    ext = db.get(PairedExtension, ext_id)
    if ext is None or ext.status != "paired":
        raise HTTPException(404, "no such paired extension")
    ext.status, ext.token_hash = "removed", None
    db.commit()
    return Response(status_code=204)


def _enc(ts: datetime, pid: str) -> str:
    return base64.urlsafe_b64encode(f"{ts.isoformat()}|{pid}".encode()).decode()


def _dec(cursor: str) -> tuple[datetime, str]:
    try:
        ts, pid = base64.urlsafe_b64decode(cursor.encode()).decode().split("|", 1)
        dt = datetime.fromisoformat(ts)
        if dt.tzinfo is None:
            raise ValueError("naive datetime")
        return dt, pid
    except ValueError:
        raise HTTPException(400, "bad cursor") from None


def _like(q: str) -> str:
    escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _cls_dict(c: Classification | None) -> dict | None:
    if c is None:
        return None
    return {
        "provider": c.provider, "model": c.model, "summary": c.summary, "category": c.category,
        "priority": c.priority, "deadline": c.deadline, "tags": c.tags, "confidence": c.confidence,
        "created_at": c.created_at, "error": c.error,
    }


def effective(classification: dict | None, corrected: str | None, taste: int) -> dict | None:
    """What the user sees: their correction, then the learned shift. Applied on read so no classifier can overwrite it."""
    if classification is None:
        return None
    category, priority = classification["category"], classification["priority"]
    if corrected and corrected != category:
        category = corrected
        priority = 1 if corrected == "noise" else max(priority, BASE_PRIORITY[corrected])
    shifted = priority if category == "noise" else max(1, min(5, priority + taste))
    return classification | {"category": category, "priority": shifted, "corrected": corrected is not None, "taste": shifted - priority}


@router.put("/posts/{post_id}/feedback", status_code=204)
def put_feedback(post_id: str, body: FeedbackIn, db: Session = Depends(get_db)):
    if db.get(Post, post_id) is None:
        raise HTTPException(404, "post not found")
    row = db.get(Feedback, post_id)
    if row is None:
        row = Feedback(post_id=post_id)
        db.add(row)
    for name in body.model_fields_set:
        value = getattr(body, name)
        if value is not None or name == "category":
            setattr(row, name, value)
    row.updated_at = utcnow()
    db.commit()
    return Response(status_code=204)


@router.get("/learning")
def learning(request: Request, db: Session = Depends(get_db)):
    def count(*where):
        return db.scalar(select(func.count()).select_from(Feedback).where(*where))

    kept = or_(Feedback.saved, Feedback.done)
    return {"model": request.app.state.learner.state, "corrections": count(Feedback.category.is_not(None)),
            "kept": count(kept), "dismissed": count(Feedback.dismissed, ~kept)}


@router.get("/posts", response_model=PostPage)
def list_posts(
    source: str | None = None,
    kind: str | None = None,
    category: str | None = None,
    min_priority: int | None = Query(None, ge=1, le=5),
    q: str | None = Query(None, max_length=200),
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Post, Classification, Feedback.category)
        .outerjoin(Classification, and_(Classification.post_id == Post.id, Classification.is_current.is_(True)))
        .outerjoin(Feedback, Feedback.post_id == Post.id)
        .order_by(Post.ingested_at.desc(), Post.id.desc())
    )
    if source:
        stmt = stmt.where(Post.source == source)
    if kind:
        stmt = stmt.where(Post.kind == kind)
    if category:
        stmt = stmt.where(func.coalesce(Feedback.category, Classification.category) == category)
    if q:
        pat = _like(q)
        stmt = stmt.where(or_(
            Post.text.like(pat, escape="\\"),
            Post.author.like(pat, escape="\\"),
            Classification.summary.like(pat, escape="\\"),
            cast(Classification.tags, String).like(pat, escape="\\"),
        ))
    if cursor:
        ts, pid = _dec(cursor)
        stmt = stmt.where(or_(Post.ingested_at < ts, and_(Post.ingested_at == ts, Post.id < pid)))
    # shortcut: the corrected priority is computed in Python, so min_priority scans rows until the page fills; add a SQL expression if it gets slow
    if not min_priority:
        stmt = stmt.limit(limit + 1)
    page = []
    more = False
    for p, c, fixed in db.execute(stmt.execution_options(yield_per=200)):
        eff = effective(_cls_dict(c), fixed, p.taste)
        if min_priority and (eff is None or eff["priority"] < min_priority):
            continue
        if len(page) == limit:
            more = True
            break
        page.append((p, eff))
    items = [PostOut.model_validate(p, from_attributes=True).model_copy(update={"classification": eff}) for p, eff in page]
    return PostPage(items=items, next_cursor=_enc(page[-1][0].ingested_at, page[-1][0].id) if more else None)
