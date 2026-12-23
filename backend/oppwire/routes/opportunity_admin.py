from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..deps import get_db, require_admin
from ..opportunities.luma import fetch_places
from ..opportunities.normalize import FetchError
from ..opportunities.settings import (
    OpportunitySettings,
    load_opportunity_settings,
    save_opportunity_settings,
)
from ..opportunities.worker import default_client

router = APIRouter(prefix="/admin/opportunities", dependencies=[Depends(require_admin)])
SourceName = Literal["devfolio", "unstop", "luma"]


def _view(request: Request, db: Session) -> dict:
    return {"settings": load_opportunity_settings(db), "worker": request.app.state.opportunity_worker.status()}


@router.get("/settings")
def get_opportunity_settings(request: Request, db: Session = Depends(get_db)):
    return _view(request, db)


@router.put("/settings")
def put_opportunity_settings(body: OpportunitySettings, request: Request, db: Session = Depends(get_db)):
    save_opportunity_settings(db, body)
    request.app.state.opportunity_worker.reset_schedule()
    return _view(request, db)


@router.post("/sync", status_code=202)
async def sync_opportunities(request: Request, source: SourceName | None = None):
    worker = request.app.state.opportunity_worker
    return {"started": worker.request_sync(source), "worker": worker.status()}


@router.get("/luma-places")
async def luma_places():
    try:
        async with default_client() as client:
            return {"places": await fetch_places(client)}
    except FetchError as e:
        raise HTTPException(502, str(e)) from None
