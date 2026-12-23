from __future__ import annotations

import logging

from fastapi import APIRouter, Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..deps import get_db, require_extension
from ..llm.worker import reclassify
from ..models import PairedExtension
from ..posts import upsert_posts
from ..schemas import IngestRequest, IngestResponse

log = logging.getLogger("oppwire.ingest")
router = APIRouter()


@router.post("/ingest", response_model=IngestResponse)
def ingest(body: IngestRequest, ext: PairedExtension = Depends(require_extension), db: Session = Depends(get_db)):
    try:
        accepted, dupes, stale = upsert_posts(db, body.posts)
        db.commit()
    except IntegrityError:  # two flushes raced on the same new id: retry sees it as existing
        db.rollback()
        accepted, dupes, stale = upsert_posts(db, body.posts)
        db.commit()
    for pid in stale:  # their classification still quotes the old image text
        reclassify(db, None, pid)
    log.info("ingest", extra={"event": "ingest", "extension_id": ext.id, "accepted": accepted, "duplicates": dupes})
    return IngestResponse(accepted=accepted, duplicates=dupes)
