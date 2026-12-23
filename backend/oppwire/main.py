from __future__ import annotations

import asyncio
import contextlib
import logging
import threading
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import __version__
from .config import Config
from .db import make_engine, make_session_factory, run_migrations
from .deps import FailureLimiter
from .learn.learner import Learner
from .llm.secrets_store import SecretStore
from .llm.worker import Worker
from .media.video_worker import VideoWorker
from .media.worker import MediaWorker
from .opportunities.worker import OpportunityWorker
from .routes import (
    admin,
    custom_feeds,
    ingest,
    llm_admin,
    media_admin,
    opportunity_admin,
    pairing,
)

log = logging.getLogger("oppwire.http")


def create_app(config: Config, admin_token: str, secrets: SecretStore | None = None) -> FastAPI:
    config.data_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    engine = make_engine(config.db_url)
    run_migrations(engine)

    secrets = secrets or SecretStore()
    session_factory = make_session_factory(engine)
    learner = Learner()
    worker = Worker(session_factory, secrets, learner=learner)
    media_worker = MediaWorker(session_factory, secrets)
    video_worker = VideoWorker(session_factory)
    opportunity_worker = OpportunityWorker(session_factory)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        loops = (worker, media_worker, video_worker, opportunity_worker) if config.run_worker else ()
        if config.run_worker:  # a daemon thread: a first-run download must not hold up startup or shutdown
            threading.Thread(target=learner.load, daemon=True).start()
        tasks = [asyncio.create_task(w.run_forever()) for w in loops]
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task

    app = FastAPI(title="Oppwire", version=__version__, docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.config = config
    app.state.admin_token = admin_token
    app.state.engine = engine
    app.state.session_factory = session_factory
    app.state.secrets = secrets
    app.state.worker = worker
    app.state.learner = learner
    app.state.media_worker = media_worker
    app.state.video_worker = video_worker
    app.state.opportunity_worker = opportunity_worker
    app.state.pair_limiter = FailureLimiter(limit=5, window=60)

    # Added last = outermost: host check runs before anything else (DNS-rebinding guard).
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.cors_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Oppwire-Instance"],
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(config.allowed_hosts))

    @app.middleware("http")
    async def access_log(request: Request, call_next):
        t0 = time.perf_counter()
        resp = await call_next(request)
        # path only: query strings can carry search text
        log.info("request", extra={"event": "http", "method": request.method, "path": request.url.path,
                                   "status": resp.status_code, "ms": round((time.perf_counter() - t0) * 1000)})
        return resp

    @app.get("/health")
    def health():
        return {"ok": True, "version": __version__}

    app.include_router(pairing.router)
    app.include_router(ingest.router)
    app.include_router(admin.router)
    app.include_router(llm_admin.router)
    app.include_router(media_admin.router)
    app.include_router(opportunity_admin.router)
    app.include_router(custom_feeds.router)
    return app
