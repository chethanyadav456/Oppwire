import pytest
from conftest import make_post

from oppwire.llm.base import UserPrefs
from oppwire.llm.worker import builtin_pass
from oppwire.models import Feedback
from oppwire.schemas import post_id

HIRING = "We're hiring a Rust engineer. Apply by Friday, closes soon!"   # opportunity, priority 4
CHATTY = "good morning everyone, hope you have a lovely day"             # noise, priority 1


@pytest.fixture
def ctx(client, dev, admin, app):
    class C:
        def add(self, text, n=1, classify=True):
            post = make_post(n, text=text)
            client.post("/ingest", json={"posts": [post]}, headers=dev)
            if classify:
                with app.state.session_factory() as s:
                    builtin_pass(s, UserPrefs())
            return post_id("x", post["native_id"])

        def send(self, pid, **body):
            return client.put(f"/admin/posts/{pid}/feedback", json=body, headers=admin).status_code

        def shown(self, pid):
            return next(p for p in client.get("/admin/posts", headers=admin).json()["items"] if p["id"] == pid)["classification"]

    return C()


def test_correction_wins_and_survives_reclassify(ctx, client, admin):
    pid = ctx.add(HIRING)
    assert ctx.send(pid, category="noise") == 204
    assert (ctx.shown(pid)["category"], ctx.shown(pid)["priority"], ctx.shown(pid)["corrected"]) == ("noise", 1, True)
    client.post(f"/admin/posts/{pid}/reclassify", headers=admin)
    assert ctx.shown(pid)["category"] == "noise"
    ctx.send(pid, category=None)
    assert (ctx.shown(pid)["category"], ctx.shown(pid)["corrected"]) == ("opportunity", False)


def test_correcting_from_noise_gives_the_category_its_normal_priority(ctx):
    pid = ctx.add(CHATTY)
    ctx.send(pid, category="event")
    assert ctx.shown(pid)["priority"] == 3


def test_partial_update_keeps_other_fields(ctx, app):
    pid = ctx.add(HIRING)
    ctx.send(pid, saved=True)
    ctx.send(pid, dismissed=True)
    with app.state.session_factory() as s:
        row = s.get(Feedback, pid)
        assert (row.saved, row.dismissed, row.done, row.category) == (True, True, False, None)


def test_bad_requests(ctx):
    pid = ctx.add(HIRING)
    assert ctx.send("nope", saved=True) == 404
    assert ctx.send(pid) == 422
    assert ctx.send(pid, category="spam") == 422


def test_feedback_before_classification_is_accepted(ctx):
    pid = ctx.add(HIRING, classify=False)
    assert ctx.send(pid, category="news") == 204
    assert ctx.shown(pid) is None


def test_category_filter_uses_the_correction(ctx, client, admin):
    pid = ctx.add(HIRING)
    ctx.send(pid, category="news")
    assert [p["id"] for p in client.get("/admin/posts?category=news", headers=admin).json()["items"]] == [pid]
