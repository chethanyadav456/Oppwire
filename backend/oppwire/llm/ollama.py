from __future__ import annotations

import base64

import httpx

from ..schemas import ClassificationOut
from .base import (
    IMAGE_PROMPT,
    NotAuthenticated,
    NotConfigured,
    PostView,
    ProviderError,
    ProviderStatus,
    ProviderUnavailable,
    RateLimited,
    UserPrefs,
    ask_with_repair,
    http_error,
    model_names,
    response_schema,
    system_prompt,
    user_payload,
)
from .openai_compat import retry_after

DEFAULT_BASE = "http://127.0.0.1:11434"
DEFAULT_MODEL = "llama3.2:3b"


class OllamaProvider:
    name = "ollama"

    def __init__(self, base_url: str | None = None, model: str | None = None, timeout: float = 300):
        self.base = (base_url or DEFAULT_BASE).rstrip("/")
        try:
            httpx.URL(self.base)
        except httpx.InvalidURL:
            raise NotConfigured("The base URL is not valid. Fix it in AI settings.") from None
        self.model = model or DEFAULT_MODEL
        self.timeout = timeout

    async def _chat(self, client: httpx.AsyncClient, messages: list[dict], **extra) -> str:
        r = await client.post(f"{self.base}/api/chat", json={"model": self.model, "messages": messages, "stream": False,
                                                            "options": {"temperature": 0}, **extra})
        if r.status_code == 404:
            raise ProviderUnavailable(f"Model '{self.model}' is not pulled. Run: ollama pull {self.model}")
        if r.status_code in (401, 403):  # cloud models, or a proxy in front of Ollama
            raise NotAuthenticated("Ollama rejected the request as unauthorized.")
        if r.status_code == 429:
            raise RateLimited("Ollama rate limit", retry_after(r))
        if r.status_code >= 400:
            raise http_error(r.status_code, f"Ollama returned HTTP {r.status_code}.")
        message = "Ollama returned an unexpected response shape."
        try:
            return r.json()["message"]["content"] or ""
        except ValueError:  # a web page or a redirect: this is not the API
            raise ProviderUnavailable(message) from None
        except (KeyError, TypeError):
            raise ProviderError(message) from None

    async def classify_batch(self, posts: list[PostView], prefs: UserPrefs) -> list[ClassificationOut]:
        if not posts:
            return []
        base = [{"role": "system", "content": system_prompt()}, {"role": "user", "content": user_payload(posts, prefs)}]
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                return await ask_with_repair(lambda m: self._chat(client, m, format=response_schema()), base, posts)
        except httpx.HTTPError as e:
            raise ProviderUnavailable(f"Could not reach Ollama ({type(e).__name__}). Is it running?") from None

    async def read_image(self, data: bytes, mime: str) -> str:
        messages = [{"role": "user", "content": IMAGE_PROMPT, "images": [base64.b64encode(data).decode()]}]
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                return (await self._chat(client, messages, options={"temperature": 0, "num_predict": 1024})).strip()
        except (httpx.HTTPError, httpx.InvalidURL) as e:
            raise ProviderUnavailable(f"Could not reach Ollama ({type(e).__name__}). Is it running?") from None

    async def health(self) -> ProviderStatus:
        s = ProviderStatus(provider=self.name, ok=False)
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                r = await client.get(f"{self.base}/api/tags")
            r.raise_for_status()
        except httpx.HTTPError:
            return s.model_copy(update={"installed": False, "message": f"Ollama is not reachable at {self.base}.",
                                        "hint": "Install Ollama from ollama.com and start it."})
        s.installed = True
        try:
            names = model_names(r.json(), "models", "name")
        except ValueError:
            return s.model_copy(update={"message": "Ollama returned an invalid model list."})
        if self.model not in names and f"{self.model}:latest" not in names:
            return s.model_copy(update={"model_available": False, "message": f"Model '{self.model}' is not pulled yet.",
                                        "hint": f"ollama pull {self.model}"})
        return s.model_copy(update={"ok": True, "model_available": True, "message": f"Ollama ready (model {self.model})."})
