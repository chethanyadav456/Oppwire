"""Refines the keyword classification with the local model, and learns from the user's feedback.

Called from the classification worker, so it never runs beside itself. Does nothing until the model is loaded.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import Session

from ..llm.base import PROMPT_PATH, UserPrefs
from ..llm.builtin import classify_builtin
from ..llm.worker import _view
from ..models import Classification, Embedding, Feedback, Post, Setting
from .embedder import load_embedder
from .model import LogReg, fit

log = logging.getLogger("oppwire.learn")
SEED_PATH = PROMPT_PATH.parent / "seed_posts.jsonl"
STAMP_KEY = "learn_stamp"
CHUNK = 128
MAX_LABELLED = 5000
MIN_EACH = 5  # kept and dismissed posts needed before ordering learns anything
TASTE_CUT = 0.35  # of three classes; measured so that posts like neither side almost never move
CORRECTION_WEIGHT = 5.0


def _matrix(blobs: list[bytes]) -> np.ndarray:
    return np.frombuffer(b"".join(blobs), dtype=np.float32).reshape(len(blobs), -1)


class Learner:
    def __init__(self, load=load_embedder, seeds: Path = SEED_PATH):
        self._load, self.seeds_path = load, seeds
        self.embedder = None
        self.state = "downloading"
        self.category_head: LogReg | None = None
        self.taste_head: LogReg | None = None
        self.stamp = None
        self._stamp_loaded = False
        self._seeds: tuple[list[str], np.ndarray] | None = None

    def load(self) -> None:
        try:
            self.embedder = self._load()
            self.state = "ready"
        except Exception as e:  # noqa: BLE001 - keyword rules carry on; tried again at the next start
            self.state = "unavailable"
            log.warning("model not loaded", extra={"event": "learner_unavailable", "error": type(e).__name__})

    def step(self, db: Session, prefs: UserPrefs) -> dict:
        stats = {"embedded": 0, "retrained": False, "rescored": 0}
        if self.embedder is None:
            if self.state == "unavailable":  # "keyword classifier, as before": shifts from an earlier run must not linger
                self._clear_taste(db)
                db.commit()
            return stats
        new = self._embed(db)
        stats["embedded"] = len(new)
        stamp = self._stamp(db)
        if not self._stamp_loaded:
            # Rows in the database reflect the stamp persisted by the last completed step, so a plain restart has
            # nothing to rescore. Drift means feedback was never applied (written just before shutdown, say).
            self._stamp_loaded = True
            self.stamp = self._persisted_stamp(db)
        labels_changed = stamp != self.stamp
        retrain = labels_changed or self.category_head is None  # the heads are in memory, so they always train at startup
        if retrain:
            self._train(db)
            db.rollback()  # discard the read snapshot if another session committed during training
        only = None if labels_changed else new  # None means every post
        if labels_changed and self.taste_head is None:
            self._clear_taste(db)  # including posts that have no vector at the moment
        self._set_taste(db, only)
        stats["rescored"] = self._rescore(db, prefs, only)
        self._persist_stamp(db, stamp)  # commits with the rescore, so the two never disagree
        db.commit()
        self.stamp, stats["retrained"] = stamp, retrain
        return stats

    def _persisted_stamp(self, db: Session) -> tuple | None:
        row = db.get(Setting, STAMP_KEY)
        value = row.value if row else None
        if not isinstance(value, list) or len(value) != 5 or value[0] != self.embedder.name:
            return None
        try:
            return (int(value[1]), value[2] if isinstance(value[2], str) else None, int(value[3]),
                    value[4] if value[4] is None else int(value[4]))
        except (TypeError, ValueError):
            return None

    def _persist_stamp(self, db: Session, stamp: tuple) -> None:
        value = [self.embedder.name, *stamp]
        if row := db.get(Setting, STAMP_KEY):
            if row.value != value:  # an unchanged stamp is the common case; rewriting it would churn the WAL every pass
                row.value = value
        else:
            db.add(Setting(key=STAMP_KEY, value=value))

    def _embed(self, db: Session) -> list[str]:
        name = self.embedder.name
        posts = db.scalars(
            select(Post).outerjoin(Embedding, and_(Embedding.post_id == Post.id, Embedding.model == name))
            .where(Embedding.post_id.is_(None)).order_by(Post.ingested_at.desc()).limit(CHUNK)).all()
        if not posts:
            return []
        texts = {p.id: _view(p).text for p in posts}
        db.rollback()  # end the read, so a change committed while the model runs is seen below
        vectors = self.embedder.embed(list(texts.values()))
        done = []
        for (post_id, text), vector in zip(texts.items(), vectors):
            post = db.get(Post, post_id)
            if post is not None and _view(post).text == text:  # otherwise it is embedded again next time
                db.merge(Embedding(post_id=post_id, model=name, vector=vector.astype(np.float32).tobytes()))
                done.append(post_id)
        db.commit()
        return done

    def _stamp(self, db: Session) -> tuple:
        """Changes whenever the training labels do: new feedback, a new provider answer, or a labelled post embedded.
        JSON-safe (the datetime is a string) so the value survives a roundtrip through the settings table unchanged."""
        mine = Embedding.model == self.embedder.name
        said = db.execute(select(func.count(), func.max(Feedback.updated_at))
                          .join(Embedding, and_(Embedding.post_id == Feedback.post_id, mine))).one()
        judged = db.execute(select(func.count(), func.max(Classification.id))
                            .join(Embedding, and_(Embedding.post_id == Classification.post_id, mine))
                            .where(Classification.provider != "builtin", Classification.error.is_(None))).one()
        return (said[0], said[1].isoformat() if said[1] else None, *judged)

    def _train(self, db: Session) -> None:
        mine = Embedding.model == self.embedder.name
        if self._seeds is None:
            rows = [json.loads(line) for line in self.seeds_path.read_text(encoding="utf-8").splitlines() if line.strip()]
            self._seeds = ([r["category"] for r in rows], self.embedder.embed([r["text"] for r in rows]))
        labels: dict[str, tuple[str, float, bytes]] = {}
        judged = db.execute(
            select(Classification.post_id, Classification.category, Embedding.vector)
            .join(Embedding, and_(Embedding.post_id == Classification.post_id, mine))
            .where(Classification.provider != "builtin", Classification.error.is_(None)).order_by(Classification.id))
        for post_id, category, vector in judged:  # later answers replace earlier ones
            labels[post_id] = (category, 1.0, vector)
        labels = dict(list(labels.items())[-MAX_LABELLED:])
        corrected = db.execute(
            select(Feedback.post_id, Feedback.category, Embedding.vector)
            .join(Embedding, and_(Embedding.post_id == Feedback.post_id, mine)).where(Feedback.category.is_not(None)))
        for post_id, category, vector in corrected:
            labels[post_id] = (category, CORRECTION_WEIGHT, vector)

        categories, vectors = self._seeds
        y = categories + [c for c, _, _ in labels.values()]
        weight = np.array([1.0] * len(categories) + [w for _, w, _ in labels.values()])
        X = np.vstack([vectors, _matrix([v for _, _, v in labels.values()])]) if labels else vectors
        self.category_head = fit(X, y, weight)

        said = db.execute(select(Feedback.saved, Feedback.done, Feedback.dismissed, Embedding.vector)
                          .join(Embedding, and_(Embedding.post_id == Feedback.post_id, mine))).all()
        rated = [("keep" if saved or done else "drop", vector) for saved, done, dismissed, vector in said
                 if saved or done or dismissed]
        kept = sum(label == "keep" for label, _ in rated)
        self.taste_head = None
        if min(kept, len(rated) - kept) >= MIN_EACH:
            # The example posts stand for "neither": with only keep and drop, every unrelated post would land on one side.
            self.taste_head = fit(np.vstack([_matrix([v for _, v in rated]), vectors]),
                                  [label for label, _ in rated] + ["other"] * len(categories), np.ones(len(rated) + len(categories)))

    @staticmethod
    def _clear_taste(db: Session) -> None:
        db.execute(update(Post).where(Post.taste != 0).values(taste=0))

    def _set_taste(self, db: Session, only: list[str] | None) -> None:
        if only is not None and not only:
            return
        stmt = (select(Post.id, Post.taste, Embedding.vector)
                .join(Embedding, and_(Embedding.post_id == Post.id, Embedding.model == self.embedder.name)))
        if only is not None:
            stmt = stmt.where(Post.id.in_(only))
        rows = db.execute(stmt).all()
        if not rows:
            return
        shift = np.zeros(len(rows), dtype=int)
        if self.taste_head is not None:
            probabilities = self.taste_head.proba(_matrix([v for _, _, v in rows]))
            keep, drop = (probabilities[:, self.taste_head.classes.index(label)] for label in ("keep", "drop"))
            shift = np.where((keep >= TASTE_CUT) & (keep > drop), 1, np.where((drop >= TASTE_CUT) & (drop > keep), -1, 0))
        if changed := [{"id": post_id, "taste": int(s)} for (post_id, old, _), s in zip(rows, shift) if old != s]:
            db.execute(update(Post), changed)

    def _rescore(self, db: Session, prefs: UserPrefs, only: list[str] | None) -> int:
        """Rewrites current built-in results in place. Provider results and source-verified listings are left alone."""
        stmt = (select(Post, Classification, Embedding.vector)
                .join(Classification, and_(Classification.post_id == Post.id, Classification.is_current.is_(True)))
                .join(Embedding, and_(Embedding.post_id == Post.id, Embedding.model == self.embedder.name))
                .where(Classification.provider == "builtin", Post.kind.is_(None)))
        if only is not None:
            stmt = stmt.where(or_(Classification.model.is_(None), Post.id.in_(only)))
        rows = db.execute(stmt).all()
        if not rows:
            return 0
        probabilities = self.category_head.proba(_matrix([v for _, _, v in rows]))
        for (post, current, _), row in zip(rows, probabilities):
            best = int(row.argmax())
            out = classify_builtin(_view(post), prefs, learned=(self.category_head.classes[best], round(float(row[best]), 2)))
            current.category, current.priority, current.confidence = out.category, out.priority, out.confidence
            current.model = self.embedder.name
        return len(rows)
