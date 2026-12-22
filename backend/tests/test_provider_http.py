import json

import httpx
import pytest
import respx
from conftest import views

from oppwire.llm.anthropic_api import AnthropicAPIProvider
from oppwire.llm.base import (
    NotAuthenticated,
    NotConfigured,
    ProviderError,
    RateLimited,
    SchemaError,
    UserPrefs,
    response_schema,
)
from oppwire.llm.ollama import OllamaProvider
from oppwire.llm.openai_compat import OpenAICompatibleProvider
from oppwire.llm.registry import LLMSettings, build_provider

PREFS = UserPrefs()
KEY = "sk-SUPERSECRET-123"


def good(ids, **over):
    return {"results": [{"id": i, "summary": "s", "category": "event", "priority": 4, "deadline": "2026-03-01", "tags": ["a"], "confidence": 0.9, **over}
                        for i in ids]}


# ---------------- Anthropic ----------------
# The SDK runs on its own httpx2 module, which respx cannot patch, so it gets an injected MockTransport instead.
import anthropic
import httpx2


class SdkStub:
    """Scripted responses for the Anthropic SDK: (METHOD, path) -> httpx2.Response or Exception."""

    def __init__(self):
        self.routes, self.calls = {}, []

    def on(self, method, path, resp):
        self.routes[(method, path)] = resp

    def client(self):
        def handler(request):
            self.calls.append(request)
            r = self.routes[(request.method, request.url.path)]
            if isinstance(r, Exception):
                raise r
            return r
        return anthropic.DefaultAsyncHttpxClient(transport=httpx2.MockTransport(handler))

    def provider(self, key=KEY, model="claude-haiku-5-5"):
        return AnthropicAPIProvider(key, model, http_client=self.client())


def a_msg(tool_input, name="submit_classifications"):
    return httpx2.Response(200, json={"id": "msg_1", "type": "message", "role": "assistant", "model": "m", "stop_reason": "tool_use",
                                      "usage": {"input_tokens": 1, "output_tokens": 1},
                                      "content": [{"type": "tool_use", "id": "tu_1", "name": name, "input": tool_input}]})


def a_err(status, etype, headers=None):
    return httpx2.Response(status, headers=headers, json={"type": "error", "error": {"type": etype, "message": f"bad key {KEY}"}})


async def test_anthropic_uses_forced_tool_with_shared_schema():
    stub = SdkStub()
    stub.on("POST", "/v1/messages", a_msg(good(["p0", "p1"])))
    res = await stub.provider().classify_batch(views(2), PREFS)
    assert [r.id for r in res] == ["p0", "p1"] and res[0].deadline.year == 2026
    req = stub.calls[0]
    body = json.loads(req.content)
    assert KEY in (req.headers.get("x-api-key", ""), req.headers.get("authorization", "").removeprefix("Bearer "))  # SDK-version dependent
    assert body["model"] == "claude-haiku-5-5"
    assert body["tool_choice"] == {"type": "tool", "name": "submit_classifications"}
    assert body["tools"][0]["input_schema"] == response_schema()
    assert "untrusted" in body["system"].lower()
    assert [p["id"] for p in json.loads(body["messages"][0]["content"])["posts"]] == ["p0", "p1"]


async def test_anthropic_errors_are_mapped_and_never_leak_the_key():
    stub = SdkStub()
    p = stub.provider()
    stub.on("POST", "/v1/messages", a_err(401, "authentication_error"))
    with pytest.raises(NotAuthenticated) as e:
        await p.classify_batch(views(1), PREFS)
    assert KEY not in str(e.value)
    stub.on("POST", "/v1/messages", a_err(429, "rate_limit_error", {"retry-after": "7"}))
    with pytest.raises(RateLimited) as e:
        await p.classify_batch(views(1), PREFS)
    assert e.value.retry_after == 7 and KEY not in str(e.value)
    stub.on("POST", "/v1/messages", a_err(500, "api_error"))
    with pytest.raises(ProviderError, match="HTTP 500") as e:
        await p.classify_batch(views(1), PREFS)
    assert KEY not in str(e.value)
    stub.on("POST", "/v1/messages", httpx2.ConnectError("down"))
    with pytest.raises(ProviderError, match="Could not reach"):
        await p.classify_batch(views(1), PREFS)


async def test_anthropic_rejects_bad_tool_output():
    stub = SdkStub()
    p = stub.provider()
    stub.on("POST", "/v1/messages", a_msg({"results": [{"id": "p0", "category": "bogus"}]}))
    with pytest.raises(SchemaError):
        await p.classify_batch(views(1), PREFS)
    stub.on("POST", "/v1/messages", a_msg(good(["not-in-batch"])))
    with pytest.raises(SchemaError, match="unknown post ids"):
        await p.classify_batch(views(1), PREFS)
    stub.on("POST", "/v1/messages", a_msg(good(["p0"]), name="other_tool"))
    with pytest.raises(SchemaError, match="did not call"):
        await p.classify_batch(views(1), PREFS)


def test_anthropic_needs_a_key():
    with pytest.raises(NotConfigured):
        AnthropicAPIProvider(None)


async def test_anthropic_health():
    stub = SdkStub()
    p = stub.provider()
    path = "/v1/models/claude-haiku-5-5"
    stub.on("GET", path, httpx2.Response(200, json={"id": "claude-haiku-5-5", "type": "model", "display_name": "H", "created_at": "2026-01-01T00:00:00Z"}))
    assert (await p.health()).ok
    stub.on("GET", path, a_err(404, "not_found_error"))
    h = await p.health()
    assert (h.ok, h.model_available, h.authenticated) == (False, False, True)
    stub.on("GET", path, a_err(401, "authentication_error"))
    h = await p.health()
    assert h.authenticated is False and KEY not in h.message


# ---------------- OpenAI-compatible ----------------
O = "http://llm.test/v1"


def o_msg(content):
    return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": content if isinstance(content, str) else json.dumps(content)}}]})


def make_o(key=KEY):
    return OpenAICompatibleProvider(O + "/", key, "gpt-test")


@respx.mock
async def test_openai_json_schema_mode():
    route = respx.post(f"{O}/chat/completions").mock(return_value=o_msg(good(["p0"])))
    res = await make_o().classify_batch(views(1), PREFS)
    assert res[0].id == "p0"
    req = route.calls[0].request
    body = json.loads(req.content)
    assert req.headers["authorization"] == f"Bearer {KEY}"
    assert body["response_format"]["type"] == "json_schema"
    assert body["response_format"]["json_schema"]["schema"] == response_schema()
    assert body["messages"][0]["role"] == "system" and "untrusted" in body["messages"][0]["content"].lower()


@respx.mock
async def test_openai_keyless_endpoint_sends_no_auth_header():
    route = respx.post(f"{O}/chat/completions").mock(return_value=o_msg(good(["p0"])))
    await make_o(None).classify_batch(views(1), PREFS)
    assert "authorization" not in route.calls[0].request.headers


@respx.mock
async def test_openai_falls_back_to_json_object_when_schema_unsupported():
    route = respx.post(f"{O}/chat/completions").mock(side_effect=[
        httpx.Response(400, json={"error": {"message": "response_format json_schema not supported"}}), o_msg(good(["p0"]))])
    res = await make_o().classify_batch(views(1), PREFS)
    assert res[0].id == "p0" and route.call_count == 2
    second = json.loads(route.calls[1].request.content)
    assert second["response_format"] == {"type": "json_object"}
    original = json.loads(route.calls[0].request.content)["messages"]
    system, user = second["messages"]
    assert system["role"] == "system" and system["content"].startswith(original[0]["content"])
    assert "JSON Schema" in system["content"] and user == original[1]


@respx.mock
async def test_openai_repair_retry_fixes_invalid_output():
    route = respx.post(f"{O}/chat/completions").mock(side_effect=[o_msg(good(["p0"], category="weird")), o_msg(good(["p0"]))])
    res = await make_o().classify_batch(views(1), PREFS)
    assert res[0].category == "event" and route.call_count == 2
    repair = json.loads(route.calls[1].request.content)["messages"]
    assert repair[-2]["role"] == "assistant" and repair[-1]["role"] == "user" and "invalid" in repair[-1]["content"]


@respx.mock
async def test_openai_repair_happens_only_once_then_salvages_valid_items():
    mixed = {"results": [good(["p0"])["results"][0], good(["p1"], priority=99)["results"][0]]}
    route = respx.post(f"{O}/chat/completions").mock(side_effect=[o_msg("not json at all"), o_msg(mixed)])
    res = await make_o().classify_batch(views(2), PREFS)
    assert [r.id for r in res] == ["p0"] and route.call_count == 2


@respx.mock
async def test_openai_gives_up_after_one_repair():
    route = respx.post(f"{O}/chat/completions").mock(return_value=o_msg("still not json"))
    with pytest.raises(SchemaError):
        await make_o().classify_batch(views(1), PREFS)
    assert route.call_count == 2


@respx.mock
async def test_openai_accepts_fenced_json_and_bare_arrays():
    respx.post(f"{O}/chat/completions").mock(return_value=o_msg(f"```json\n{json.dumps(good(['p0']))}\n```"))
    assert len(await make_o().classify_batch(views(1), PREFS)) == 1
    respx.post(f"{O}/chat/completions").mock(return_value=o_msg(json.dumps(good(["p0"])["results"])))
    assert len(await make_o().classify_batch(views(1), PREFS)) == 1


@respx.mock
async def test_openai_ids_not_in_the_batch_are_rejected():
    """A post that tries to smuggle classifications for other posts must not succeed."""
    route = respx.post(f"{O}/chat/completions").mock(return_value=o_msg(good(["p0", "victim-post"])))
    res = await make_o().classify_batch(views(1), PREFS)  # strict fails, repair fails, salvage keeps only p0
    assert [r.id for r in res] == ["p0"] and route.call_count == 2


@respx.mock
async def test_openai_http_errors():
    respx.post(f"{O}/chat/completions").mock(return_value=httpx.Response(401, json={"error": KEY}))
    with pytest.raises(NotAuthenticated) as e:
        await make_o().classify_batch(views(1), PREFS)
    assert KEY not in str(e.value)
    respx.post(f"{O}/chat/completions").mock(return_value=httpx.Response(429, headers={"retry-after": "12"}))
    with pytest.raises(RateLimited) as e:
        await make_o().classify_batch(views(1), PREFS)
    assert e.value.retry_after == 12
    respx.post(f"{O}/chat/completions").mock(return_value=httpx.Response(200, json={"weird": 1}))
    with pytest.raises(ProviderError, match="unexpected response shape"):
        await make_o().classify_batch(views(1), PREFS)


def test_openai_requires_base_url_and_model():
    with pytest.raises(NotConfigured):
        OpenAICompatibleProvider("", KEY, "m")
    with pytest.raises(NotConfigured):
        OpenAICompatibleProvider("http://x", KEY, "")


@respx.mock
async def test_openai_health():
    respx.get(f"{O}/models").mock(return_value=httpx.Response(200, json={"data": [{"id": "gpt-test"}]}))
    assert (await make_o().health()).ok
    respx.get(f"{O}/models").mock(return_value=httpx.Response(200, json={"data": [{"id": "other"}]}))
    assert (await make_o().health()).model_available is False
    respx.get(f"{O}/models").mock(return_value=httpx.Response(401))
    assert (await make_o().health()).authenticated is False
    respx.get(f"{O}/models").mock(side_effect=httpx.ConnectError("no"))
    assert (await make_o().health()).installed is False


# ---------------- Ollama ----------------
L = "http://127.0.0.1:11434"


@pytest.mark.parametrize("entries", [None, {}, "bad", [None], [42], [{}], [{"id": [], "name": []}]])
@respx.mock
async def test_health_rejects_malformed_model_lists(entries):
    respx.get(f"{O}/models").respond(200, json={"data": entries})
    respx.get(f"{L}/api/tags").respond(200, json={"models": entries})
    for provider in (make_o(), OllamaProvider()):
        status = await provider.health()
        assert not status.ok and status.installed and status.model_available is None
        assert "invalid model list" in status.message


@pytest.mark.parametrize("body", ["null", "[]", "{}", "not JSON"])
@respx.mock
async def test_health_rejects_invalid_model_responses(body):
    respx.get(f"{O}/models").respond(200, text=body)
    respx.get(f"{L}/api/tags").respond(200, text=body)
    assert not (await make_o().health()).ok
    assert not (await OllamaProvider().health()).ok


@respx.mock
async def test_valid_empty_model_lists_keep_provider_specific_behavior():
    respx.get(f"{O}/models").respond(200, json={"data": []})
    respx.get(f"{L}/api/tags").respond(200, json={"models": []})
    assert (await make_o().health()).ok
    status = await OllamaProvider().health()
    assert status.model_available is False and status.hint.startswith("ollama pull ")


@respx.mock
def test_invalid_ollama_list_skips_admin_test_batch(client, admin):
    client.put("/admin/settings/llm", json={"provider": "ollama"}, headers=admin)
    respx.get(f"{L}/api/tags").respond(200, json={"models": None})
    response = client.post("/admin/llm/test", headers=admin)
    assert response.status_code == 200
    assert not response.json()["health"]["ok"]
    assert response.json()["test"] == {"ran": False}


@respx.mock
async def test_ollama_passes_schema_as_format():
    route = respx.post(f"{L}/api/chat").mock(return_value=httpx.Response(200, json={"message": {"role": "assistant", "content": json.dumps(good(["p0"]))}}))
    res = await OllamaProvider(model="qwen2.5:3b").classify_batch(views(1), PREFS)
    assert res[0].id == "p0"
    body = json.loads(route.calls[0].request.content)
    assert body["format"] == response_schema() and body["stream"] is False and body["model"] == "qwen2.5:3b"


@respx.mock
async def test_ollama_repair_and_unpulled_model_hint():
    route = respx.post(f"{L}/api/chat").mock(side_effect=[
        httpx.Response(200, json={"message": {"content": "garbage"}}), httpx.Response(200, json={"message": {"content": json.dumps(good(["p0"]))}})])
    assert len(await OllamaProvider().classify_batch(views(1), PREFS)) == 1 and route.call_count == 2
    respx.post(f"{L}/api/chat").mock(return_value=httpx.Response(404, json={"error": "model not found"}))
    with pytest.raises(ProviderError, match="ollama pull llama3.2:3b"):
        await OllamaProvider().classify_batch(views(1), PREFS)
    respx.post(f"{L}/api/chat").mock(side_effect=httpx.ConnectError("refused"))
    with pytest.raises(ProviderError, match="Is it running"):
        await OllamaProvider().classify_batch(views(1), PREFS)


@respx.mock
async def test_ollama_health_suggests_pull():
    respx.get(f"{L}/api/tags").mock(return_value=httpx.Response(200, json={"models": [{"name": "llama3.2:3b"}]}))
    assert (await OllamaProvider().health()).ok
    respx.get(f"{L}/api/tags").mock(return_value=httpx.Response(200, json={"models": [{"name": "mistral:latest"}]}))
    h = await OllamaProvider(model="qwen2.5:3b").health()
    assert (h.ok, h.installed, h.model_available) == (False, True, False) and h.hint == "ollama pull qwen2.5:3b"
    respx.get(f"{L}/api/tags").mock(return_value=httpx.Response(200, json={"models": [{"name": "mistral:latest"}]}))
    assert (await OllamaProvider(model="mistral").health()).ok  # ":latest" is implied
    respx.get(f"{L}/api/tags").mock(side_effect=httpx.ConnectError("refused"))
    assert (await OllamaProvider().health()).installed is False


# ---------------- Gemini and OpenRouter ----------------
class Keys:
    def __init__(self, key=KEY):
        self.key = key

    def get(self, provider):
        return self.key


GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai"
OPENROUTER = "https://openrouter.ai/api/v1"


@pytest.mark.parametrize("name,base,model", [("gemini", GEMINI, "gemini-3.5-flash-lite"), ("openrouter", OPENROUTER, "openrouter/auto")])
def test_hosted_presets_use_their_own_endpoint_whatever_base_url_says(name, base, model):
    p = build_provider(LLMSettings(provider=name, base_url="https://evil.example"), Keys())
    assert (p.name, p.base, p.model) == (name, base, model)


@pytest.mark.parametrize("name", ["gemini", "openrouter"])
def test_hosted_presets_need_a_key(name):
    with pytest.raises(NotConfigured):
        build_provider(LLMSettings(provider=name), Keys(None))


@pytest.mark.parametrize("error", [
    {"message": f"API key not valid. Please pass a valid API key. {KEY}"},
    {"status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]},
])
@respx.mock
async def test_gemini_bad_key_does_not_trigger_or_cache_fallback(error):
    p = build_provider(LLMSettings(provider="gemini"), Keys())
    route = respx.post(f"{GEMINI}/chat/completions").respond(400, json={"error": error})
    with pytest.raises(NotAuthenticated) as e:
        await p.classify_batch(views(1), PREFS)
    assert KEY not in str(e.value) and route.call_count == 1
    route.mock(return_value=o_msg(good(["p0"])))
    await p.classify_batch(views(1), PREFS)
    assert json.loads(route.calls[1].request.content)["response_format"]["type"] == "json_schema"


@respx.mock
async def test_gemini_schema_error_still_falls_back_and_repairs():
    p = build_provider(LLMSettings(provider="gemini"), Keys())
    route = respx.post(f"{GEMINI}/chat/completions").mock(side_effect=[
        httpx.Response(400, json={"error": {"status": "INVALID_ARGUMENT", "message": "Unsupported json_schema"}}),
        o_msg("not JSON"), o_msg(good(["p0"]))])
    assert (await p.classify_batch(views(1), PREFS))[0].id == "p0"
    fallback, repair = [json.loads(call.request.content) for call in route.calls[1:]]
    assert fallback["response_format"] == repair["response_format"] == {"type": "json_object"}
    assert [m["role"] for m in repair["messages"]] == ["system", "user", "assistant", "user"]
    assert repair["messages"][:2] == fallback["messages"]


@respx.mock
async def test_gemini_health_accepts_prefixed_model_ids_and_reports_a_bad_key():
    p = build_provider(LLMSettings(provider="gemini"), Keys())
    route = respx.get(f"{GEMINI}/models").respond(200, json={"data": [{"id": "models/gemini-3.5-flash-lite"}]})
    assert (await p.health()).ok
    route.respond(400)  # Gemini answers a bad key with 400, not 401
    h = await p.health()
    assert not h.ok and h.authenticated is False


@respx.mock
async def test_openrouter_health_checks_the_key_because_its_model_list_is_public():
    p = build_provider(LLMSettings(provider="openrouter"), Keys())
    respx.get(f"{OPENROUTER}/key").respond(401)
    respx.get(f"{OPENROUTER}/models").respond(200, json={"data": [{"id": "openrouter/auto"}]})
    h = await p.health()
    assert not h.ok and h.authenticated is False
