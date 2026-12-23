from datetime import UTC, datetime, timedelta
from itertools import count

import pytest
from conftest import make_post
from sqlalchemy import select

from oppwire.db import utcnow
from oppwire.llm.base import NotAuthenticated, NotConfigured, ProviderError, RateLimited
from oppwire.llm.claude_cli import ClaudeCodeCLIProvider
from oppwire.models import Classification, Post
from oppwire.schemas import ClassificationOut, post_id

HIRING = "We're hiring a Rust engineer. Apply by Friday, closes soon!"        # opportunity, urgent: prio 4, conf .7
CHATTY = "good morning everyone, hope you have a lovely day"                    # no signal: noise, conf .3 (unsure)
GIVEAWAY = "GIVEAWAY! follow me and like for a chance to win, use code SAVE"   # confident noise: prio 1, conf .8
NEWS = "Acme announced a new release, now available everywhere"                # news: prio 2, conf .7


class FakeProvider:
    name = "fake"
    model = "fake-1"

    def __init__(self, fail=None, skip=()):
        self.batches, self.fail, self.skip = [], fail, set(skip)

    async def classify_batch(self, posts, prefs):
        self.batches.append([p.id for p in posts])
        if self.fail:
            raise self.fail
        return [ClassificationOut(id=p.id, summary="llm", category="opportunity", priority=5, tags=[], confidence=0.95)
                for p in posts if p.id not in self.skip]

    async def health(self):
        raise NotImplementedError


@pytest.fixture
def ctx(client, dev, admin, app):
    clock = [1000.0]
    app.state.worker.clock = lambda: clock[0]
    provider = FakeProvider()
    app.state.worker.build = lambda s, secrets: provider

    class C:
        pass
    c = C()
    c.client, c.dev, c.admin, c.app, c.clock, c.provider, c.worker = client, dev, admin, app, clock, provider, app.state.worker

    def ingest(*texts):
        posts = [make_post(i, text=t) for i, t in enumerate(texts, start=len(c.ids))]
        client.post("/ingest", json={"posts": posts}, headers=dev)
        c.ids += [post_id("x", p["native_id"]) for p in posts]
        return [post_id("x", p["native_id"]) for p in posts]

    def configure(**kw):
        body = {"provider": "claude_cli"} | kw
        assert client.put("/admin/settings/llm", json=body, headers=admin).status_code == 200

    def rows(pid):
        with app.state.session_factory() as s:
            return s.scalars(select(Classification).where(Classification.post_id == pid).order_by(Classification.id)).all()

    c.ids, c.ingest, c.configure, c.rows = [], ingest, configure, rows
    return c


async def test_provider_off_runs_only_the_builtin_classifier(ctx):
    ids = ctx.ingest(HIRING, GIVEAWAY)
    stats = await ctx.worker.run_once()
    assert stats["builtin"] == 2 and stats["batch"] == 0 and ctx.provider.batches == []
    cur = {i: [r for r in ctx.rows(i) if r.is_current] for i in ids}
    assert all(len(v) == 1 and v[0].provider == "builtin" for v in cur.values())
    assert cur[ids[0]][0].category == "opportunity" and cur[ids[1]][0].category == "noise"


async def test_a_deadline_near_the_end_of_a_long_transcript_is_classified(ctx):
    (pid,) = ctx.ingest("watch this video")
    with ctx.app.state.session_factory() as s:
        s.get(Post, pid).video_text = "intro " + "x" * 8000 + " The deadline is 2026-03-01."
        s.commit()
    await ctx.worker.run_once()
    assert next(r for r in ctx.rows(pid) if r.is_current).deadline == datetime(2026, 3, 1, tzinfo=UTC)


async def test_gating_sends_important_or_unsure_posts_only(ctx):
    a, b, _c, _d = ctx.ingest(HIRING, CHATTY, GIVEAWAY, NEWS)
    ctx.configure()
    await ctx.worker.run_once()
    assert set(ctx.provider.batches[0]) == {a, b}, "important (priority>=3) and unsure (confidence<0.6) only"


async def test_thresholds_are_configurable(ctx):
    a, b, _c, d = ctx.ingest(HIRING, CHATTY, GIVEAWAY, NEWS)
    ctx.configure(priority_threshold=5, confidence_threshold=0.0)
    await ctx.worker.run_once()
    assert ctx.provider.batches == []
    ctx.configure(priority_threshold=2, confidence_threshold=0.75)  # now news (prio 2) and the .7-confidence ones qualify
    await ctx.worker.run_once()
    assert set(ctx.provider.batches[0]) == {a, b, d}


async def test_batches_by_size_most_important_first(ctx):
    ids = ctx.ingest(*[HIRING] * 7)
    ctx.configure(batch_size=3, max_batches_per_hour=0)
    sizes = []
    for _ in range(4):
        await ctx.worker.run_once()
    sizes = [len(b) for b in ctx.provider.batches]
    assert sizes == [3, 3, 1]
    assert sorted(x for batch in ctx.provider.batches for x in batch) == sorted(ids)


async def test_llm_result_becomes_current_and_history_is_kept(ctx):
    (a,) = ctx.ingest(HIRING)
    ctx.configure()
    stats = await ctx.worker.run_once()
    assert stats["classified"] == 1
    rows = ctx.rows(a)
    assert [(r.provider, r.is_current) for r in rows] == [("builtin", False), ("claude_cli", True)]
    assert rows[1].model == "fake-1" and rows[1].priority == 5
    item = ctx.client.get("/admin/posts", headers=ctx.admin).json()["items"][0]
    assert item["classification"]["provider"] == "claude_cli" and item["classification"]["summary"] == "llm"
    assert ctx.client.get("/admin/posts", params={"min_priority": 5}, headers=ctx.admin).json()["items"][0]["id"] == a


async def test_a_provider_ranked_listing_keeps_its_canonical_title(ctx):
    post = make_post(1, source="devfolio", kind="hackathon", text="AI Hackathon\nType: Hackathon\nRegistration closes: 2027-01-01T00:00:00+00:00")
    ctx.client.post("/ingest", json={"posts": [post]}, headers=ctx.dev)
    ctx.configure()
    await ctx.worker.run_once()
    pid = post_id("devfolio", "1")
    current = next(r for r in ctx.rows(pid) if r.is_current)
    assert current.provider == "claude_cli"
    assert current.summary == "AI Hackathon"
    assert current.priority == 5


async def test_rerunning_is_idempotent(ctx):
    ids = ctx.ingest(HIRING, CHATTY)
    ctx.configure()
    await ctx.worker.run_once()
    before = {i: len(ctx.rows(i)) for i in ids}
    for _ in range(3):
        stats = await ctx.worker.run_once()
        assert stats["batch"] == 0 and stats["builtin"] == 0
    assert len(ctx.provider.batches) == 1
    assert {i: len(ctx.rows(i)) for i in ids} == before
    for i in ids:
        assert sum(r.is_current for r in ctx.rows(i)) == 1


@pytest.mark.parametrize("step", [1, 0, -1], ids=["forward", "same-tick", "backward"])
async def test_failures_are_recorded_and_capped_then_reclassify_reopens(ctx, monkeypatch, step):
    start = utcnow()
    ticks = count(0, step)
    monkeypatch.setattr("oppwire.llm.worker.utcnow", lambda: start + timedelta(seconds=next(ticks)))
    (a,) = ctx.ingest(HIRING)
    ctx.configure(max_batches_per_hour=0)
    ctx.provider.fail = ProviderError("model exploded")
    for _ in range(4):
        await ctx.worker.run_once()
    assert len(ctx.provider.batches) == 2, "MAX_ATTEMPTS per post, no infinite retry loop"
    rows = ctx.rows(a)
    errs = [r for r in rows if r.error]
    assert len(errs) == 2 and all(not r.is_current and r.error == "model exploded" and r.provider == "claude_cli" for r in errs)
    assert next(r for r in rows if r.is_current).provider == "builtin", "the built-in result stays visible"
    assert ctx.client.post("/admin/llm/reclassify", headers=ctx.admin).json() == {"reset": 1}
    ctx.provider.fail = None
    await ctx.worker.run_once()
    assert len(ctx.provider.batches) == 3
    assert next(r for r in ctx.rows(a) if r.is_current).provider == "claude_cli"


async def test_posts_missing_from_the_response_get_an_error_row(ctx):
    _a, b = ctx.ingest(HIRING, HIRING)
    ctx.configure()
    ctx.provider.skip = {b}
    stats = await ctx.worker.run_once()
    assert (stats["classified"], stats["errors"]) == (1, 1)
    assert any(r.error and "no result" in r.error for r in ctx.rows(b))


@pytest.fixture
def cli(ctx, fake_claude):
    """The real ClaudeCodeCLIProvider behind the worker, talking to the fake `claude`."""
    ctx.worker.build = lambda s, secrets: ClaudeCodeCLIProvider()
    return fake_claude


def ingest_eligible(ctx, n=4):
    """n distinguishable posts the built-in classifier hands to the LLM, plus one it does not."""
    return ctx.ingest(*[f"{HIRING} (opening {i})" for i in range(n)], GIVEAWAY)[:n]


def summary(rows):
    return [(r.provider, r.is_current, r.error) for r in rows]


async def test_split_retry_classifies_every_post_and_charges_none(ctx, cli):
    ids = ingest_eligible(ctx)
    ctx.configure()
    cli.script("missing", "ok", "ok")
    stats = await ctx.worker.run_once()
    first, *halves = cli.sent_ids()
    assert set(first) == set(ids), "the whole eligible batch was sent first"
    assert halves == [first[:2], first[2:]], "then each half exactly once"
    assert (stats["classified"], stats["errors"]) == (4, 0)
    for i in ids:
        assert summary(ctx.rows(i)) == [("builtin", False, None), ("claude_cli", True, None)]


@pytest.mark.parametrize("modes, bad", [(("missing", "exit1", "ok"), 0), (("missing", "ok", "exit1"), 1)],
                         ids=["first-half-fails", "second-half-fails"])
async def test_a_failed_half_is_charged_only_to_its_own_posts(ctx, cli, modes, bad):
    ingest_eligible(ctx)
    ctx.configure()
    cli.script(*modes)
    stats = await ctx.worker.run_once()
    sent = cli.sent_ids()
    assert len(sent) == 3, "the whole batch, then each half"
    failed, kept = sent[1 + bad], sent[2 - bad]
    assert (stats["classified"], stats["errors"]) == (2, 2)
    for i in kept:
        assert summary(ctx.rows(i)) == [("builtin", False, None), ("claude_cli", True, None)]
    for i in failed:
        builtin, error = ctx.rows(i)
        assert (builtin.provider, builtin.is_current, error.provider, error.is_current) == ("builtin", True, "claude_cli", False)
        assert "no result" in error.error
    cli.script("ok")
    await ctx.worker.run_once()
    assert [set(ids) for ids in cli.sent_ids()] == [set(failed)], "only the failed posts are offered again"
    for i in failed:
        *history, last = ctx.rows(i)
        assert [bool(r.error) for r in history] == [False, True], "one attempt was spent"
        assert (last.provider, last.is_current, last.error) == ("claude_cli", True, None)


@pytest.mark.parametrize("mode, skipped", [("ratelimit", "rate_limited"), ("notlogged", "auth")])
async def test_a_pause_during_the_retry_persists_nothing_and_spends_no_attempts(ctx, cli, mode, skipped):
    ids = ingest_eligible(ctx)
    ctx.configure()
    cli.script("missing", "ok", mode)
    assert (await ctx.worker.run_once())["skipped"] == skipped
    assert len(cli.sent_ids()) == 3 and ctx.worker.paused_until > ctx.clock[0]
    for i in ids:
        assert summary(ctx.rows(i)) == [("builtin", True, None)], "not even the half that succeeded is stored"


async def test_unexpected_exception_does_not_crash_the_worker(ctx):
    (_a,) = ctx.ingest(HIRING)
    ctx.configure()
    ctx.provider.fail = RuntimeError("secret internals: sk-123")
    stats = await ctx.worker.run_once()
    assert stats["errors"] == 1
    assert "sk-123" not in ctx.worker.last_error and "RuntimeError" in ctx.worker.last_error


async def test_rate_limit_pauses_without_blaming_posts(ctx):
    (a,) = ctx.ingest(HIRING)
    ctx.configure(max_batches_per_hour=0)
    ctx.provider.fail = RateLimited("limit", retry_after=600)
    assert (await ctx.worker.run_once())["skipped"] == "rate_limited"
    assert not [r for r in ctx.rows(a) if r.error], "a rate limit is not the post's fault"
    ctx.provider.fail = None
    assert (await ctx.worker.run_once())["skipped"] == "paused"
    assert len(ctx.provider.batches) == 1
    assert ctx.worker.status()["paused_for_seconds"] > 0
    ctx.clock[0] += 601
    assert (await ctx.worker.run_once())["classified"] == 1


async def test_rate_limit_backoff_grows(ctx):
    ctx.ingest(HIRING)
    ctx.configure(max_batches_per_hour=0)
    ctx.provider.fail = RateLimited("limit")
    pauses = []
    for _ in range(3):
        await ctx.worker.run_once()
        pauses.append(round(ctx.worker.paused_until - ctx.clock[0]))
        ctx.clock[0] += pauses[-1] + 1
    assert pauses == [120, 240, 480]


async def test_hourly_batch_limit(ctx):
    ctx.ingest(*[HIRING] * 4)
    ctx.configure(batch_size=1, max_batches_per_hour=2)
    results = [(await ctx.worker.run_once())["skipped"] for _ in range(3)]
    assert results == [None, None, "hourly_limit"] and len(ctx.provider.batches) == 2
    ctx.clock[0] += 3601
    assert (await ctx.worker.run_once())["skipped"] is None


@pytest.mark.parametrize("exc", [NotConfigured("no key"), NotAuthenticated("bad key")])
async def test_config_and_auth_problems_pause_and_surface(ctx, exc):
    (a,) = ctx.ingest(HIRING)
    ctx.configure()
    ctx.provider.fail = exc
    assert (await ctx.worker.run_once())["skipped"] == "auth"
    assert ctx.worker.last_error == str(exc) and not [r for r in ctx.rows(a) if r.error]
    status = ctx.client.get("/admin/settings/llm", headers=ctx.admin).json()["worker"]
    assert status["last_error"] == str(exc) and status["paused_for_seconds"] > 0


async def test_unconfigured_provider_does_not_burn_attempts(ctx):
    (a,) = ctx.ingest(HIRING)
    ctx.worker.build = __import__("oppwire.llm.registry", fromlist=["build_provider"]).build_provider
    ctx.configure(provider="anthropic")  # no key stored
    assert (await ctx.worker.run_once())["skipped"] == "not_configured"
    assert "API key" in ctx.worker.last_error and not [r for r in ctx.rows(a) if r.error]


async def test_changing_settings_clears_a_pause(ctx):
    ctx.ingest(HIRING)
    ctx.configure()
    ctx.provider.fail = NotAuthenticated("x")
    await ctx.worker.run_once()
    assert ctx.worker.paused_until > ctx.clock[0]
    ctx.configure(model="other")
    assert ctx.worker.paused_until == 0


def test_reclassify_single_post(client, dev, admin):
    from conftest import make_post
    client.post("/ingest", json={"posts": [make_post(1), make_post(2)]}, headers=dev)
    ids = [p["id"] for p in client.get("/admin/posts", headers=admin).json()["items"]]
    assert client.post(f"/admin/posts/{ids[0]}/reclassify", headers=admin).json() == {"reset": 1}
    assert client.post("/admin/posts/nope/reclassify", headers=admin).status_code == 404
    assert client.post(f"/admin/posts/{ids[0]}/reclassify", headers=dev).status_code == 401


async def test_a_broken_learner_does_not_stop_the_provider(ctx):
    class Broken:
        def step(self, db, prefs):
            raise RuntimeError("boom")

    ctx.worker.learner = Broken()
    ctx.ingest(HIRING)
    ctx.configure()
    await ctx.worker.run_once()
    assert ctx.provider.batches


async def test_a_locked_keychain_pauses_instead_of_crashing(ctx, memory_keyring, monkeypatch):
    from keyring.errors import KeyringError

    def locked(*a):
        raise KeyringError("locked")

    (a,) = ctx.ingest(HIRING)
    ctx.worker.build = __import__("oppwire.llm.registry", fromlist=["build_provider"]).build_provider
    ctx.configure(provider="gemini")
    monkeypatch.setattr(memory_keyring, "get_password", locked)
    assert (await ctx.worker.run_once())["skipped"] == "not_configured"
    assert "keychain" in ctx.worker.last_error and ctx.worker.paused_until > ctx.clock[0]
    assert not [r for r in ctx.rows(a) if r.error]


async def test_saving_an_api_key_clears_a_pause(ctx):
    ctx.ingest(HIRING)
    ctx.configure()
    ctx.provider.fail = NotAuthenticated("x")
    await ctx.worker.run_once()
    media = ctx.app.state.media_worker
    ctx.worker.rl_streak, media.paused_until = 3, ctx.clock[0] + 300
    media.deferred.add("some-post")
    assert ctx.worker.paused_until > ctx.clock[0]
    r = ctx.client.put("/admin/secrets/gemini", json={"api_key": "k"}, headers=ctx.admin)
    assert r.status_code == 204
    assert (ctx.worker.paused_until, ctx.worker.rl_streak, media.paused_until) == (0, 0, 0)
    assert media.deferred == set()
