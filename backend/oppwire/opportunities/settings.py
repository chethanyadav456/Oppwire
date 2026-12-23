from __future__ import annotations

import re

from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from ..models import Setting

SETTINGS_KEY = "opportunities"
STATE_KEY = "opportunities.state"
_PLACE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


class SourceToggle(BaseModel):
    enabled: bool = True


class LumaSettings(SourceToggle):
    local: bool = True
    places: list[str] = Field(default_factory=list, max_length=10)

    @field_validator("places")
    @classmethod
    def _places(cls, values: list[str]) -> list[str]:
        out = []
        for value in values:
            slug = value.strip().lower()
            if not _PLACE.fullmatch(slug):
                raise ValueError("Luma places use lowercase letters, numbers and hyphens")
            if slug not in out:
                out.append(slug)
        return out


class OpportunitySettings(BaseModel):
    enabled: bool = True
    interval_hours: int = Field(6, ge=1, le=24)
    devfolio: SourceToggle = Field(default_factory=SourceToggle)
    unstop: SourceToggle = Field(default_factory=SourceToggle)
    luma: LumaSettings = Field(default_factory=LumaSettings)


def load_opportunity_settings(db: Session) -> OpportunitySettings:
    row = db.get(Setting, SETTINGS_KEY)
    return OpportunitySettings.model_validate(row.value) if row else OpportunitySettings()


def save_opportunity_settings(db: Session, settings: OpportunitySettings) -> None:
    value = settings.model_dump(mode="json")
    row = db.get(Setting, SETTINGS_KEY)
    if row:
        row.value = value
    else:
        db.add(Setting(key=SETTINGS_KEY, value=value))
    db.commit()


def load_opportunity_state(db: Session) -> dict:
    row = db.get(Setting, STATE_KEY)
    return row.value.copy() if row and isinstance(row.value, dict) else {}


def save_opportunity_state(db: Session, state: dict) -> None:
    row = db.get(Setting, STATE_KEY)
    if row:
        row.value = state
    else:
        db.add(Setting(key=STATE_KEY, value=state))
    db.commit()
