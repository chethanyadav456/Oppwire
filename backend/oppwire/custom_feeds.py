"""Backend storage for user-defined sidebar feeds."""
from __future__ import annotations

from sqlalchemy.orm import Session

from .models import Setting
from .schemas import CustomFeed, CustomFeedsDocument

KEY = "custom_feeds"


def load_custom_feeds(db: Session) -> list[CustomFeed]:
    row = db.get(Setting, KEY)
    if not row:
        return []
    return CustomFeedsDocument.model_validate({"feeds": row.value}).feeds


def save_custom_feeds(db: Session, document: CustomFeedsDocument) -> None:
    value = [feed.model_dump(mode="json") for feed in document.feeds]
    row = db.get(Setting, KEY)
    if row:
        row.value = value
    else:
        db.add(Setting(key=KEY, value=value))
    db.commit()
