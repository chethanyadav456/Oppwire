import base64
import json

import httpx
import httpx2
import pytest
import respx
from test_provider_http import SdkStub

from oppwire.llm.anthropic_api import AnthropicAPIProvider
from oppwire.llm.base import (
    IMAGE_PROMPT,
    NotAuthenticated,
    NotConfigured,
    ProviderError,
    ProviderUnavailable,
    RateLimited,
)
from oppwire.llm.claude_cli import ClaudeCodeCLIProvider
from oppwire.llm.ollama import OllamaProvider
from oppwire.llm.openai_compat import OpenAICompatibleProvider

B64 = base64.b64encode(b"img").decode()


def openai():
    return OpenAICompatibleProvider(base_url="https://llm.test/v1", api_key="k", model="m")


@respx.mock
async def test_openai_sends_the_image_and_returns_the_text():
    route = respx.post("https://llm.test/v1/chat/completions").respond(200, json={"choices": [{"message": {"content": " Apply by Friday \n"}}]})
    assert await openai().read_image(b"img", "image/png") == "Apply by Friday"
    content = json.loads(route.calls[0].request.content)["messages"][0]["content"]
    assert content == [{"type": "text", "text": IMAGE_PROMPT},
                       {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{B64}"}}]


@respx.mock
async def test_openai_401_raises_not_authenticated():
    respx.post("https://llm.test/v1/chat/completions").respond(401)
    with pytest.raises(NotAuthenticated):
        await openai().read_image(b"img", "image/png")


@respx.mock
async def test_ollama_sends_the_image_without_a_format():
    route = respx.post("http://127.0.0.1:11434/api/chat").respond(200, json={"message": {"content": "Hello\n"}})
    assert await OllamaProvider().read_image(b"img", "image/png") == "Hello"
    body = json.loads(route.calls[0].request.content)
    assert body["messages"] == [{"role": "user", "content": IMAGE_PROMPT, "images": [B64]}]
    assert "format" not in body and body["options"]["num_predict"] == 1024


@respx.mock
async def test_ollama_unreachable_is_a_provider_error():
    respx.post("http://127.0.0.1:11434/api/chat").mock(side_effect=httpx.ConnectError("no"))
    with pytest.raises(ProviderError):
        await OllamaProvider().read_image(b"img", "image/png")


async def test_anthropic_sends_the_image_and_returns_the_text():
    stub = SdkStub()  # the SDK's httpx2 is invisible to respx
    stub.on("POST", "/v1/messages", httpx2.Response(200, json={
        "id": "m", "type": "message", "role": "assistant", "model": "x", "stop_reason": "end_turn", "stop_sequence": None,
        "content": [{"type": "text", "text": "Meetup Friday"}], "usage": {"input_tokens": 1, "output_tokens": 1}}))
    assert await stub.provider().read_image(b"img", "image/png") == "Meetup Friday"
    body = json.loads(stub.calls[0].content)
    assert body["max_tokens"] == 1024
    assert body["messages"][0]["content"] == [
        {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": B64}},
        {"type": "text", "text": IMAGE_PROMPT}]


def test_claude_cli_cannot_read_images():
    assert not hasattr(ClaudeCodeCLIProvider(), "read_image")


SECRET = "sk-SUPERSECRET-123"
ADAPTERS = pytest.mark.parametrize("adapter", ["openai", "ollama", "anthropic"])


async def read_error(adapter, outcome, provider=None) -> ProviderError:
    """What read_image raises when the server answers with `outcome` (a status code, a response or an exception name)."""
    if adapter == "anthropic":
        stub = SdkStub()
        if isinstance(outcome, str):
            reply = getattr(httpx2, outcome)(SECRET)
        else:
            reply = httpx2.Response(outcome, headers={"retry-after": "7"}, json={"type": "error", "error": {"message": SECRET}})
        stub.on("POST", "/v1/messages", reply)
        provider = stub.provider()
        with pytest.raises(ProviderError) as e:
            await provider.read_image(b"img", "image/png")
        return e.value
    if adapter == "ollama":
        provider, url = OllamaProvider(), "http://127.0.0.1:11434/api/chat"
    else:
        provider, url = provider or openai(), "https://llm.test/v1/chat/completions"
    if isinstance(outcome, int):
        outcome = httpx.Response(outcome, headers={"retry-after": "7"}, json={"error": SECRET})
    with respx.mock:
        if isinstance(outcome, str):
            respx.post(url).mock(side_effect=getattr(httpx, outcome)(SECRET))
        else:
            respx.post(url).mock(return_value=outcome)
        with pytest.raises(ProviderError) as e:
            await provider.read_image(b"img", "image/png")
    return e.value


@ADAPTERS
@pytest.mark.parametrize("status,expected", [
    (400, ProviderError), (413, ProviderError), (422, ProviderError),
    (401, NotAuthenticated), (403, NotAuthenticated), (429, RateLimited),
    (402, ProviderUnavailable), (404, ProviderUnavailable), (405, ProviderUnavailable), (408, ProviderUnavailable),
    (500, ProviderUnavailable), (503, ProviderUnavailable), (529, ProviderUnavailable),
])
async def test_http_status_says_whether_the_image_or_the_provider_is_at_fault(adapter, status, expected):
    error = await read_error(adapter, status)
    assert type(error) is expected and SECRET not in str(error)
    if expected is RateLimited:
        assert error.retry_after == 7


@ADAPTERS
@pytest.mark.parametrize("failure", ["ConnectError", "ConnectTimeout", "ReadTimeout", "RemoteProtocolError"])
async def test_transport_failure_means_the_provider_is_unavailable(adapter, failure):
    error = await read_error(adapter, failure)
    assert type(error) is ProviderUnavailable and SECRET not in str(error)


@pytest.mark.parametrize("adapter", ["openai", "ollama"])
@pytest.mark.parametrize("response", [httpx.Response(200, text="<html>sign in</html>"), httpx.Response(301, headers={"location": "/"})])
async def test_reply_that_is_not_from_the_api_means_unavailable(adapter, response):
    assert type(await read_error(adapter, response)) is ProviderUnavailable


@pytest.mark.parametrize("body,expected", [
    ({"error": {"code": 502, "message": SECRET}}, ProviderUnavailable),  # OpenRouter: failed after accepting the request
    ({"error": {"code": 429, "message": SECRET}}, ProviderUnavailable),
    ({"error": {"code": 400, "message": SECRET}}, ProviderError),
    ({"choices": [{"finish_reason": "content_filter", "message": {}}]}, ProviderError),
])
async def test_openai_compatible_200_without_content(body, expected):
    error = await read_error("openai", httpx.Response(200, json=body))
    assert type(error) is expected and SECRET not in str(error)


@ADAPTERS
def test_malformed_base_url_is_a_configuration_error(adapter):
    # Caught where the provider is built, so neither worker ever charges a post for a typo in AI settings.
    build = {"openai": lambda: OpenAICompatibleProvider(base_url="http://llm.test:port", api_key="k", model="m"),
             "ollama": lambda: OllamaProvider(base_url="http://llm.test:port"),
             "anthropic": lambda: AnthropicAPIProvider("k", "m", base_url="http://llm.test:port")}[adapter]
    with pytest.raises(NotConfigured, match="base URL is not valid"):
        build()


async def test_gemini_bad_key_on_an_image_is_an_auth_failure():
    gemini = OpenAICompatibleProvider(base_url="https://llm.test/v1", api_key="k", model="m", name="gemini")
    response = httpx.Response(400, json={"error": {"status": "INVALID_ARGUMENT", "details": [{"reason": "API_KEY_INVALID"}]}})
    assert type(await read_error("openai", response, gemini)) is NotAuthenticated
