import asyncio
import json

import pytest
from conftest import views

from oppwire.llm.base import (
    MissingStructuredOutput,
    NotAuthenticated,
    NotConfigured,
    PostView,
    ProviderError,
    RateLimited,
    SchemaError,
    UserPrefs,
    response_schema,
    system_prompt,
)
from oppwire.llm.claude_cli import ClaudeCodeCLIProvider
from oppwire.schemas import ClassificationOut

PREFS = UserPrefs(interests=["rust"])


def arg(args, flag):
    return args[args.index(flag) + 1]


def script_calls(monkeypatch, provider, *outcomes):
    """Replaces _call: outcome n is raised if it is an exception, else call n classifies every post it is given."""
    sent = []

    async def call(posts, prefs):
        sent.append([p.id for p in posts])
        if isinstance(outcome := outcomes[len(sent) - 1], BaseException):
            raise outcome
        return [ClassificationOut(id=p.id, summary="s", category="event", priority=4, tags=[], confidence=0.9) for p in posts]

    monkeypatch.setattr(provider, "_call", call)
    return sent


async def test_success_builds_the_documented_command(fake_claude, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-should-not-leak-to-cli")
    monkeypatch.setenv("CLAUDE_CODE_USE_BEDROCK", "1")
    res = await ClaudeCodeCLIProvider().classify_batch(views(3), PREFS)
    assert [r.id for r in res] == ["p0", "p1", "p2"]
    (call,) = fake_claude.calls()
    a = call["args"]
    assert "--bare" not in a, "bare mode ignores the subscription login"
    assert a[0] == "-p" and "stdin" in a[1]
    assert arg(a, "--system-prompt") == system_prompt()
    assert arg(a, "--model") == "haiku"
    assert arg(a, "--output-format") == "json"
    assert json.loads(arg(a, "--json-schema")) == response_schema()
    assert arg(a, "--tools") == "", "no tools granted"
    assert "--no-session-persistence" in a and "--strict-mcp-config" in a
    assert call["cwd_listing"] == [], "runs in a fresh empty dir"
    assert call["anthropic_env"] == [], "API-key env vars are stripped so the subscription is used"
    sent = json.loads(call["stdin"])
    assert [p["id"] for p in sent["posts"]] == ["p0", "p1", "p2"] and sent["preferences"]["interests"] == ["rust"]


async def test_model_is_configurable(fake_claude):
    await ClaudeCodeCLIProvider(model="sonnet").classify_batch(views(1), PREFS)
    assert arg(fake_claude.calls()[0]["args"], "--model") == "sonnet"


async def test_empty_batch_makes_no_call(fake_claude):
    assert await ClaudeCodeCLIProvider().classify_batch([], PREFS) == []
    assert fake_claude.calls() == []


@pytest.mark.parametrize("n, halves", [
    (2, [["p0"], ["p1"]]),
    (4, [["p0", "p1"], ["p2", "p3"]]),
    (5, [["p0", "p1"], ["p2", "p3", "p4"]]),
])
async def test_missing_structured_output_retries_both_halves(fake_claude, n, halves):
    fake_claude.script("missing", "ok", "ok")
    res = await ClaudeCodeCLIProvider().classify_batch(views(n), PREFS)
    everyone = [f"p{i}" for i in range(n)]
    assert fake_claude.sent_ids() == [everyone, *halves]
    assert [r.id for r in res] == everyone


async def test_missing_on_every_call_gives_up(fake_claude):
    fake_claude.script("missing", "missing", "missing")
    with pytest.raises(MissingStructuredOutput):
        await ClaudeCodeCLIProvider().classify_batch(views(4), PREFS)
    assert len(fake_claude.calls()) == 3, "the whole batch, then each half once"


async def test_both_halves_failing_raises_the_last_retry_error(fake_claude):
    fake_claude.script("missing", "exit1", "badshape")
    with pytest.raises(SchemaError, match="schema validation failed"):
        await ClaudeCodeCLIProvider().classify_batch(views(4), PREFS)
    assert len(fake_claude.calls()) == 3


async def test_single_post_is_not_retried(fake_claude):
    fake_claude.script("missing")
    with pytest.raises(SchemaError):
        await ClaudeCodeCLIProvider().classify_batch(views(1), PREFS)
    assert len(fake_claude.calls()) == 1


async def test_output_that_violates_the_schema_is_treated_like_missing(fake_claude):
    fake_claude.script("badshape", "ok", "ok")
    res = await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)
    assert [r.id for r in res] == ["p0", "p1"] and len(fake_claude.calls()) == 3


@pytest.mark.parametrize("modes, survivors", [
    (("missing", "missing", "ok"), ["p2", "p3"]),
    (("missing", "badshape", "ok"), ["p2", "p3"]),
    (("missing", "exit1", "ok"), ["p2", "p3"]),
    (("missing", "ok", "missing"), ["p0", "p1"]),
    (("missing", "ok", "exit1"), ["p0", "p1"]),
], ids=["first-missing", "first-badshape", "first-exit1", "second-missing", "second-exit1"])
async def test_one_failed_half_keeps_the_other_halfs_results(fake_claude, modes, survivors):
    fake_claude.script(*modes)
    res = await ClaudeCodeCLIProvider().classify_batch(views(4), PREFS)
    assert [r.id for r in res] == survivors
    everyone = ["p0", "p1", "p2", "p3"]
    assert fake_claude.sent_ids() == [everyone, ["p0", "p1"], ["p2", "p3"]], "a failed first half must not skip the second"


async def test_a_valid_empty_result_is_not_a_failure(fake_claude):
    fake_claude.script("missing", "missing", "empty")
    assert await ClaudeCodeCLIProvider().classify_batch(views(4), PREFS) == []
    assert len(fake_claude.calls()) == 3


@pytest.mark.parametrize("pause", [RateLimited, NotAuthenticated, NotConfigured])
@pytest.mark.parametrize("after_success", [False, True], ids=["first-half", "second-half-after-success"])
async def test_pause_errors_on_a_retry_abort_the_batch(monkeypatch, pause, after_success):
    err = pause("stop")
    provider = ClaudeCodeCLIProvider()
    sent = script_calls(monkeypatch, provider, SchemaError("bad"), *([None] if after_success else []), err)
    with pytest.raises(pause) as raised:
        await provider.classify_batch(views(4), PREFS)
    assert raised.value is err
    assert len(sent) == 2 + after_success, "nothing runs after the pause"


@pytest.mark.parametrize("exc", [RuntimeError, asyncio.CancelledError])
async def test_unexpected_errors_and_cancellation_on_a_retry_propagate(monkeypatch, exc):
    provider = ClaudeCodeCLIProvider()
    sent = script_calls(monkeypatch, provider, SchemaError("bad"), None, exc("stop"))
    with pytest.raises(exc):
        await provider.classify_batch(views(4), PREFS)
    assert len(sent) == 3


async def test_nonzero_exit(fake_claude):
    fake_claude.script("exit1")
    with pytest.raises(ProviderError, match="exit 1.*boom"):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)
    assert len(fake_claude.calls()) == 1, "only a schema error splits the batch"


async def test_not_logged_in(fake_claude):
    fake_claude.script("notlogged")
    with pytest.raises(NotAuthenticated, match="claude login"):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)
    assert len(fake_claude.calls()) == 1


async def test_malformed_json(fake_claude):
    fake_claude.script("malformed")
    with pytest.raises(ProviderError, match="not valid JSON"):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)


async def test_rate_limit_is_distinguished(fake_claude):
    fake_claude.script("ratelimit")
    with pytest.raises(RateLimited):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)
    assert len(fake_claude.calls()) == 1


async def test_concurrency_is_one(fake_claude):
    fake_claude.script("ok", sleep=0.25)
    p = ClaudeCodeCLIProvider()
    await asyncio.gather(p.classify_batch(views(1), PREFS), ClaudeCodeCLIProvider().classify_batch(views(1), PREFS))
    a, b = sorted(fake_claude.calls(), key=lambda c: c["start"])
    assert b["start"] >= a["end"], "second call started before the first finished"


async def test_a_split_retry_holds_the_lock_for_all_three_calls(fake_claude):
    fake_claude.script("missing", "ok", "ok", "missing", "ok", "ok")
    a, b = ([PostView(id=f"{k}{i}", source="x", text="t") for i in range(4)] for k in "ab")
    await asyncio.gather(ClaudeCodeCLIProvider().classify_batch(a, PREFS), ClaudeCodeCLIProvider().classify_batch(b, PREFS))
    assert [ids[0][0] for ids in fake_claude.sent_ids()] in (list("aaabbb"), list("bbbaaa")), "another batch ran between the retries"


async def test_timeout_kills_the_process(fake_claude):
    fake_claude.script("ok", sleep=5)
    with pytest.raises(ProviderError, match="timed out"):
        await ClaudeCodeCLIProvider(timeout=0.4).classify_batch(views(1), PREFS)


async def test_binary_not_installed(monkeypatch):
    monkeypatch.setenv("PATH", "/nonexistent")
    p = ClaudeCodeCLIProvider()
    with pytest.raises(ProviderError, match="not found"):
        await p.classify_batch(views(1), PREFS)
    h = await p.health()
    assert (h.ok, h.installed) == (False, False) and "claude login" in h.hint


async def test_health_ok(fake_claude):
    h = await ClaudeCodeCLIProvider().health()
    assert h.ok and h.installed and h.authenticated and "2.1.0" in h.message
    assert "--json-schema" not in fake_claude.calls()[0]["args"]


async def test_health_not_logged_in_tells_user_what_to_run(fake_claude):
    fake_claude.script("notlogged")
    h = await ClaudeCodeCLIProvider().health()
    assert (h.ok, h.installed, h.authenticated) == (False, True, False)
    assert h.hint == "Run `claude login` in a terminal, then test again."


async def test_cancellation_kills_the_process(fake_claude, monkeypatch):
    fake_claude.script("ok", sleep=5)
    procs = []
    real = asyncio.create_subprocess_exec

    async def spy(*a, **k):
        proc = await real(*a, **k)
        procs.append(proc)
        return proc

    monkeypatch.setattr(asyncio, "create_subprocess_exec", spy)
    task = asyncio.create_task(ClaudeCodeCLIProvider().classify_batch(views(1), PREFS))
    for _ in range(200):
        if procs:
            break
        await asyncio.sleep(0.01)
    await asyncio.sleep(0.1)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert procs and procs[0].returncode is not None, "cancelling the task must not leave the claude process running"
