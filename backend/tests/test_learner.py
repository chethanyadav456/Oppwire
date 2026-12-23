import json
import zlib

import numpy as np
import pytest
from conftest import make_post
from sqlalchemy import select

from oppwire.learn.embedder import ModelUnavailable
from oppwire.learn.learner import Learner
from oppwire.llm.base import UserPrefs
from oppwire.llm.worker import builtin_pass, reclassify, write_classification
from oppwire.models import Classification, Embedding, Post
from oppwire.schemas import ClassificationOut, post_id

SEEDS = {"opportunity": "hiring engineer role apply", "event": "meetup rsvp join evening",
         "concept": "tutorial explained deep dive", "news": "announced release launch today",
         "noise": "good morning lovely day"}


class FakeEmbedder:
    name = "fake"

    def embed(self, texts):
        out = np.zeros((len(texts), 256), dtype=np.float32)
        for i, t in enumerate(texts):
            for w in t.lower().split():
                out[i, zlib.crc32(w.encode()) % 256] += 1
        return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)


@pytest.fixture
def seeds(tmp_path):
    path = tmp_path / "seeds.jsonl"
    path.write_text("\n".join(json.dumps({"category": c, "text": t}) for c, t in SEEDS.items() for _ in range(3)))
    return path


@pytest.fixture
def ctx(client, dev, admin, app, seeds):
    class C:
        learner = Learner(load=FakeEmbedder, seeds=seeds)
        n = 0

        def add(self, text, **kw):
            self.n += 1
            post = make_post(self.n, text=text, **kw)
            client.post("/ingest", json={"posts": [post]}, headers=dev)
            return post_id("x", post["native_id"])

        def step(self):
            with app.state.session_factory() as s:
                builtin_pass(s, UserPrefs())
                return self.learner.step(s, UserPrefs())

        def send(self, pid, **body):
            client.put(f"/admin/posts/{pid}/feedback", json=body, headers=admin)

        def current(self, pid):
            with app.state.session_factory() as s:
                return s.scalars(select(Classification).where(Classification.post_id == pid, Classification.is_current.is_(True))).one()

        def taste(self, pid):
            with app.state.session_factory() as s:
                return s.get(Post, pid).taste

    c = C()
    c.learner.load()
    return c


def test_correction_teaches_similar_posts(ctx):
    a, b = ctx.add("zorb quux blimp fandango alpha"), ctx.add("zorb quux blimp fandango beta")
    ctx.step()
    ctx.send(a, category="event")
    ctx.step()
    row = ctx.current(b)
    assert (row.category, row.provider, row.model, row.priority) == ("event", "builtin", "fake", 3)


def test_feedback_committed_during_training_survives_rescore(ctx, monkeypatch):
    pid = ctx.add("meetup rsvp join evening")
    train = ctx.learner._train

    def train_with_feedback(db):
        # Python 3.12's legacy sqlite3 mode doesn't start a transaction for SELECT.
        # Pin a WAL snapshot for the training reads before the other session writes.
        db.connection().exec_driver_sql("BEGIN")
        train(db)
        ctx.send(pid, saved=True)

    with monkeypatch.context() as m:
        m.setattr(ctx.learner, "_train", train_with_feedback)
        assert ctx.step()["rescored"] == 1
    assert ctx.current(pid).model == "fake"
    assert ctx.step()["retrained"]  # the new feedback was not in the training snapshot


def test_hard_rules_beat_the_model(ctx):
    pid = ctx.add("GIVEAWAY hiring engineer role apply, follow me")
    ctx.step()
    assert (ctx.current(pid).category, ctx.current(pid).priority) == ("noise", 1)


def test_taste_needs_five_of_each_and_goes_away_on_undo(ctx):
    liked = [ctx.add(f"rust compiler systems work {i}") for i in range(5)]
    hated = [ctx.add(f"crypto airdrop moon token {i}") for i in range(5)]
    fresh_good, fresh_bad = ctx.add("rust compiler systems work new"), ctx.add("crypto airdrop moon token new")
    ctx.step()
    for p in liked:
        ctx.send(p, saved=True)
    for p in hated[:4]:
        ctx.send(p, dismissed=True)
    ctx.step()
    assert ctx.taste(fresh_good) == 0
    ctx.send(hated[4], dismissed=True)
    ctx.step()
    assert (ctx.taste(fresh_good), ctx.taste(fresh_bad)) == (1, -1)
    ctx.send(hated[4], dismissed=False)
    ctx.step()
    assert (ctx.taste(fresh_good), ctx.taste(fresh_bad)) == (0, 0)


def test_provider_results_are_not_rewritten(ctx, app):
    pid = ctx.add("zorb quux blimp fandango")
    with app.state.session_factory() as s:
        write_classification(s, pid, ClassificationOut(id=pid, summary="llm", category="news", priority=2, confidence=0.9), "ollama", "m")
        s.commit()
    ctx.step()
    assert (ctx.current(pid).category, ctx.current(pid).model) == ("news", "m")


def test_structured_listings_are_not_semantically_rescored(ctx):
    pid = ctx.add("AI Hackathon\nType: Hackathon\nRegistration closes: 2027-01-01T00:00:00+00:00", kind="hackathon")
    stats = ctx.step()
    row = ctx.current(pid)
    assert stats["embedded"] == 1 and stats["rescored"] == 0
    assert (row.category, row.provider, row.model) == ("opportunity", "builtin", None)


def test_a_restart_does_not_rescore_rows_already_scored_by_this_embedder(ctx, seeds):
    ctx.add("zorb quux blimp fandango")
    assert ctx.step()["rescored"] == 1
    restarted = Learner(load=FakeEmbedder, seeds=seeds)
    restarted.load()
    ctx.learner = restarted
    assert ctx.step()["rescored"] == 0


def test_feedback_written_before_shutdown_is_applied_after_restart(ctx, seeds):
    pid = ctx.add("zorb quux blimp fandango")
    ctx.step()
    ctx.send(pid, category="event")  # the user quits before the next pass, so no step ever sees this
    restarted = Learner(load=FakeEmbedder, seeds=seeds)
    restarted.load()
    ctx.learner = restarted
    assert ctx.step()["rescored"] == 1
    assert ctx.current(pid).category == "event"
    assert ctx.step()["rescored"] == 0  # and the next pass settles again


def test_reclassify_drops_the_old_vector(ctx, app):
    pid = ctx.add("meetup rsvp join evening")
    ctx.step()
    with app.state.session_factory() as s:
        reclassify(s, None, pid)
        assert s.get(Embedding, pid) is None
    assert ctx.step()["embedded"] == 1


def test_an_edited_caption_is_embedded_again(ctx, client, dev):
    ctx.add("meetup rsvp join evening")
    ctx.step()
    client.post("/ingest", json={"posts": [make_post(1, text="announced release launch today")]}, headers=dev)
    assert ctx.step()["embedded"] == 1


def test_missing_model_leaves_the_rules_in_charge(ctx, seeds):
    def broken():
        raise ModelUnavailable("offline")

    ctx.learner = Learner(load=broken, seeds=seeds)
    ctx.learner.load()
    assert ctx.learner.state == "unavailable"
    pid = ctx.add("zorb quux blimp fandango")
    assert ctx.step() == {"embedded": 0, "retrained": False, "rescored": 0}
    assert ctx.current(pid).model is None


def test_status_counts(ctx, client, admin):
    pid = ctx.add("meetup rsvp join evening")
    ctx.send(pid, category="news", saved=True)
    assert client.get("/admin/learning", headers=admin).json() == {"model": "downloading", "corrections": 1, "kept": 1, "dismissed": 0}


def test_a_correction_still_counts_when_its_post_is_embedded_later(ctx, monkeypatch):
    monkeypatch.setattr("oppwire.learn.learner.CHUNK", 1)  # newest first, so the corrected post waits a turn
    old = ctx.add("zorb quux blimp fandango alpha")
    new = ctx.add("zorb quux blimp fandango beta")
    ctx.send(old, category="event")
    ctx.step()
    ctx.step()
    assert ctx.current(new).category == "event"


def test_a_vector_for_text_that_changed_meanwhile_is_not_stored(ctx, app):
    pid = ctx.add("meetup rsvp join evening")

    class Racing(FakeEmbedder):
        def embed(self, texts):
            if any("meetup" in t for t in texts) and len(texts) == 1:
                with app.state.session_factory() as s:
                    s.get(Post, pid).text = "announced release launch today"
                    s.commit()
            return super().embed(texts)

    ctx.learner.embedder = Racing()
    ctx.step()
    with app.state.session_factory() as s:
        assert s.get(Embedding, pid) is None


def test_taste_leaves_posts_like_neither_side_alone(ctx):
    liked = [ctx.add(f"rust compiler systems work {i}") for i in range(5)]
    hated = [ctx.add(f"crypto airdrop moon token {i}") for i in range(5)]
    ordinary = ctx.add("meetup rsvp join evening token")  # one word in common with the dismissed ones
    for p in liked:
        ctx.send(p, saved=True)
    for p in hated:
        ctx.send(p, dismissed=True)
    ctx.step()
    assert ctx.taste(ordinary) == 0


def _shifted(ctx):
    """Five kept, five dismissed, and one post like each side that has moved."""
    liked = [ctx.add(f"rust compiler systems work {i}") for i in range(5)]
    hated = [ctx.add(f"crypto airdrop moon token {i}") for i in range(5)]
    fresh = ctx.add("rust compiler systems work new")
    for p in liked:
        ctx.send(p, saved=True)
    for p in hated:
        ctx.send(p, dismissed=True)
    ctx.step()
    assert ctx.taste(fresh) == 1
    return fresh, hated


def test_taste_goes_away_when_the_model_cannot_load(ctx, seeds):
    fresh, _ = _shifted(ctx)

    def broken():
        raise ModelUnavailable("offline")

    ctx.learner = Learner(load=broken, seeds=seeds)
    ctx.learner.load()
    ctx.step()
    assert ctx.taste(fresh) == 0


def test_undo_also_clears_a_post_still_waiting_for_its_vector(ctx, app, monkeypatch):
    fresh, hated = _shifted(ctx)
    with app.state.session_factory() as s:
        s.delete(s.get(Embedding, fresh))
        s.commit()
    monkeypatch.setattr("oppwire.learn.learner.CHUNK", 0)  # not embedded again yet
    ctx.send(hated[0], dismissed=False)
    ctx.step()
    assert ctx.taste(fresh) == 0
