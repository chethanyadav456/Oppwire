import json
import logging

import httpx2
import pytest

from conftest import make_post
from oppwire.llm.anthropic_api import AnthropicAPIProvider
from oppwire.logging_setup import JsonFormatter
from test_provider_http import SdkStub, a_msg, good

KEY = "sk-ant-TOPSECRET-9f8e7d"


def test_secret_endpoints_are_admin_only_and_write_only(client, admin, dev, memory_keyring):
    body = {"api_key": KEY}
    assert client.put("/admin/secrets/anthropic", json=body).status_code == 401
    assert client.put("/admin/secrets/anthropic", json=body, headers=dev).status_code == 401
    r = client.put("/admin/secrets/anthropic", json=body, headers=admin)
    assert r.status_code == 204 and r.content == b""
    assert memory_keyring.d[("oppwire", "anthropic")] == KEY, "stored in the OS keychain"
    assert client.put("/admin/secrets/ollama", json=body, headers=admin).status_code == 404
    assert client.put("/admin/secrets/anthropic", json={"api_key": ""}, headers=admin).status_code == 422


def test_key_is_never_returned_by_any_api(client, admin, dev):
    client.put("/admin/secrets/anthropic", json={"api_key": KEY}, headers=admin)
    client.put("/admin/secrets/openai_compat", json={"api_key": KEY + "-2"}, headers=admin)
    saved = client.put("/admin/settings/llm", json={"provider": "anthropic", "model": "claude-haiku-5-5"}, headers=admin)
    responses = [saved, client.get("/admin/settings/llm", headers=admin), client.get("/admin/extensions", headers=admin),
                 client.get("/admin/posts", headers=admin), client.post("/admin/llm/test", headers=admin)]
    for r in responses:
        assert KEY not in r.text
    assert saved.json()["has_key"] == {"anthropic": True, "openai_compat": True, "gemini": False, "openrouter": False}


def test_key_is_not_in_sqlite_or_config_files(client, admin, config):
    client.put("/admin/secrets/anthropic", json={"api_key": KEY}, headers=admin)
    client.put("/admin/settings/llm", json={"provider": "anthropic"}, headers=admin)
    for f in config.data_dir.iterdir():  # db, -wal, -shm, anything else the app wrote
        assert KEY.encode() not in f.read_bytes(), f.name


def test_delete_secret(client, admin, memory_keyring):
    client.put("/admin/secrets/anthropic", json={"api_key": KEY}, headers=admin)
    assert client.delete("/admin/secrets/anthropic", headers=admin).status_code == 204
    assert client.delete("/admin/secrets/anthropic", headers=admin).status_code == 204  # idempotent
    assert ("oppwire", "anthropic") not in memory_keyring.d
    assert client.get("/admin/settings/llm", headers=admin).json()["has_key"]["anthropic"] is False


def test_settings_validation(client, admin):
    bad = [{"provider": "skynet"}, {"base_url": "file:///etc/passwd"}, {"batch_size": 0}, {"batch_size": 101},
           {"priority_threshold": 6}, {"confidence_threshold": 1.5}, {"api_key": KEY, "provider": "off", "timeout_seconds": 1}]
    for b in bad:
        assert client.put("/admin/settings/llm", json=b, headers=admin).status_code == 422, b
    ok = client.put("/admin/settings/llm", json={"provider": "ollama", "model": "m", "base_url": "http://127.0.0.1:11434",
                                                 "prefs": {"interests": ["rust"]}}, headers=admin)
    assert ok.status_code == 200 and ok.json()["settings"]["prefs"]["interests"] == ["rust"]
    assert client.get("/admin/settings/llm", headers=admin).json()["settings"]["provider"] == "ollama"


def test_defaults_are_off(client, admin):
    s = client.get("/admin/settings/llm", headers=admin).json()["settings"]
    assert (s["provider"], s["batch_size"], s["max_batches_per_hour"]) == ("off", 30, 20)


async def test_full_flow_with_a_real_key_leaves_no_trace_in_logs_or_db(client, admin, dev, app, config, caplog, monkeypatch):
    caplog.set_level(logging.DEBUG)
    client.put("/admin/secrets/anthropic", json={"api_key": KEY}, headers=admin)
    client.put("/admin/settings/llm", json={"provider": "anthropic", "model": "claude-haiku-5-5"}, headers=admin)
    text = "We're hiring a Rust engineer, apply by Friday! SECRET-POST-TEXT-42"
    client.post("/ingest", json={"posts": [make_post(1, text=text)]}, headers=dev)

    stub = SdkStub()
    stub.on("POST", "/v1/messages", a_msg(good(["PLACEHOLDER"])))

    def handler_with_real_ids(request):
        ids = [p["id"] for p in json.loads(json.loads(request.content)["messages"][0]["content"])["posts"]]
        stub.calls.append(request)
        return a_msg(good(ids))

    client_http = __import__("anthropic").DefaultAsyncHttpxClient(transport=httpx2.MockTransport(handler_with_real_ids))
    real = AnthropicAPIProvider
    monkeypatch.setattr("oppwire.llm.registry.AnthropicAPIProvider", lambda **kw: real(**kw, http_client=client_http))

    stats = await app.state.worker.run_once()
    assert stats["classified"] == 1 and len(stub.calls) == 1

    # failing path too: the error text that gets stored and logged must not carry the key
    stub.calls.clear()
    app.state.worker.paused_until = 0

    def failing(request):
        return httpx2.Response(500, json={"type": "error", "error": {"type": "api_error", "message": f"echo {KEY}"}})

    client_http2 = __import__("anthropic").DefaultAsyncHttpxClient(transport=httpx2.MockTransport(failing))
    monkeypatch.setattr("oppwire.llm.registry.AnthropicAPIProvider", lambda **kw: real(**kw, http_client=client_http2))
    client.post("/ingest", json={"posts": [make_post(2, text=text)]}, headers=dev)
    await app.state.worker.run_once()

    fmt = JsonFormatter()
    logs = "\n".join(fmt.format(r) for r in caplog.records if r.name.startswith("oppwire"))
    assert "llm_batch" in logs
    for secret in (KEY, "SECRET-POST-TEXT-42"):
        assert secret not in logs
    posts = client.get("/admin/posts", headers=admin).text + client.get("/admin/settings/llm", headers=admin).text
    assert KEY not in posts
    for f in config.data_dir.iterdir():
        assert KEY.encode() not in f.read_bytes(), f.name


def test_llm_test_endpoint_runs_health_and_a_two_post_batch(client, admin, monkeypatch):
    seen = {}

    class P:
        async def health(self):
            from oppwire.llm.base import ProviderStatus
            return ProviderStatus(provider="x", ok=True, message="fine")

        async def classify_batch(self, posts, prefs):
            from oppwire.schemas import ClassificationOut
            seen["ids"] = [p.id for p in posts]
            return [ClassificationOut(id=p.id, summary="s", category="event", priority=3, tags=[], confidence=0.8) for p in posts]

    monkeypatch.setattr("oppwire.routes.llm_admin.build_provider", lambda s, sec: P())
    client.put("/admin/settings/llm", json={"provider": "ollama"}, headers=admin)
    r = client.post("/admin/llm/test", headers=admin).json()
    assert r["health"]["ok"] and r["test"]["ok"] and len(r["test"]["results"]) == 2 and len(seen["ids"]) == 2
    assert client.post("/admin/llm/test").status_code == 401


def test_llm_test_endpoint_reports_unhealthy_and_misconfigured(client, admin, monkeypatch):
    client.put("/admin/settings/llm", json={"provider": "anthropic"}, headers=admin)  # no key stored
    r = client.post("/admin/llm/test", headers=admin).json()
    assert r["health"]["ok"] is False and "API key" in r["health"]["message"] and r["test"] == {"ran": False}
    client.put("/admin/settings/llm", json={"provider": "off"}, headers=admin)
    r = client.post("/admin/llm/test", headers=admin).json()
    assert r["health"]["ok"] and r["test"] == {"ran": False}


def test_reclassify_endpoint(client, admin, dev):
    client.post("/ingest", json={"posts": [make_post(1), make_post(2)]}, headers=dev)
    assert client.post("/admin/llm/reclassify", headers=admin).json() == {"reset": 2}
    assert client.post("/admin/llm/reclassify", params={"since": "2999-01-01T00:00:00"}, headers=admin).json() == {"reset": 0}
    assert client.post("/admin/llm/reclassify").status_code == 401


def test_llm_test_reports_a_locked_keychain_instead_of_failing(client, admin, memory_keyring, monkeypatch):
    from keyring.errors import KeyringError

    def locked(*a):
        raise KeyringError("locked")

    client.put("/admin/settings/llm", json={"provider": "anthropic"}, headers=admin)
    monkeypatch.setattr(memory_keyring, "get_password", locked)
    r = client.post("/admin/llm/test", headers=admin)
    assert r.status_code == 200
    body = r.json()
    assert body["health"]["ok"] is False and "keychain" in body["health"]["message"] and body["test"]["ran"] is False
