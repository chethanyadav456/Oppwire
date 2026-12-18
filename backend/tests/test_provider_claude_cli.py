import asyncio
import json

import pytest

from conftest import views
from oppwire.llm.base import (MissingStructuredOutput, NotAuthenticated, ProviderError, RateLimited, SchemaError, UserPrefs, response_schema,
                              system_prompt)
from oppwire.llm.claude_cli import ClaudeCodeCLIProvider

PREFS = UserPrefs(interests=["rust"])


def arg(args, flag):
    return args[args.index(flag) + 1]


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


async def test_missing_structured_output_retries_once_with_half_the_batch(fake_claude):
    fake_claude.script("missing", "ok")
    res = await ClaudeCodeCLIProvider().classify_batch(views(4), PREFS)
    calls = fake_claude.calls()
    assert len(calls) == 2
    assert len(json.loads(calls[1]["stdin"])["posts"]) == 2
    assert [r.id for r in res] == ["p0", "p1"]


async def test_missing_twice_gives_up(fake_claude):
    fake_claude.script("missing")
    with pytest.raises(MissingStructuredOutput):
        await ClaudeCodeCLIProvider().classify_batch(views(4), PREFS)
    assert len(fake_claude.calls()) == 2


async def test_single_post_is_not_retried(fake_claude):
    fake_claude.script("missing")
    with pytest.raises(SchemaError):
        await ClaudeCodeCLIProvider().classify_batch(views(1), PREFS)
    assert len(fake_claude.calls()) == 1


async def test_output_that_violates_the_schema_is_treated_like_missing(fake_claude):
    fake_claude.script("badshape", "ok")
    res = await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)
    assert len(res) == 1 and len(fake_claude.calls()) == 2


async def test_nonzero_exit(fake_claude):
    fake_claude.script("exit1")
    with pytest.raises(ProviderError, match="exit 1.*boom"):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)


async def test_not_logged_in(fake_claude):
    fake_claude.script("notlogged")
    with pytest.raises(NotAuthenticated, match="claude login"):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)


async def test_malformed_json(fake_claude):
    fake_claude.script("malformed")
    with pytest.raises(ProviderError, match="not valid JSON"):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)


async def test_rate_limit_is_distinguished(fake_claude):
    fake_claude.script("ratelimit")
    with pytest.raises(RateLimited):
        await ClaudeCodeCLIProvider().classify_batch(views(2), PREFS)


async def test_concurrency_is_one(fake_claude):
    fake_claude.script("ok", sleep=0.25)
    p = ClaudeCodeCLIProvider()
    await asyncio.gather(p.classify_batch(views(1), PREFS), ClaudeCodeCLIProvider().classify_batch(views(1), PREFS))
    a, b = sorted(fake_claude.calls(), key=lambda c: c["start"])
    assert b["start"] >= a["end"], "second call started before the first finished"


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
