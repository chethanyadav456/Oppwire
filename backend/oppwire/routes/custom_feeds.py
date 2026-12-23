from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..custom_feeds import load_custom_feeds, save_custom_feeds
from ..deps import get_db, require_admin
from ..schemas import CustomFeedsDocument

router = APIRouter(prefix="/admin/custom-feeds", dependencies=[Depends(require_admin)])


@router.get("")
def get_custom_feeds(db: Session = Depends(get_db)):
    return {"feeds": load_custom_feeds(db)}


@router.put("")
def put_custom_feeds(body: CustomFeedsDocument, db: Session = Depends(get_db)):
    save_custom_feeds(db, body)
    return {"feeds": load_custom_feeds(db)}
