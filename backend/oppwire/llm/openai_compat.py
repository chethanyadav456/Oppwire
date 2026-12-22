"""Any OpenAI-compatible /chat/completions endpoint: OpenAI, Gemini's compat endpoint, OpenRouter, Groq, LM Studio, vLLM."""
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


def retry_after(r: httpx.Response) -> float | None:
    v = r.headers.get("retry-after", "")
    return float(v) if v.replace(".", "", 1).isdigit() else None


class OpenAICompatibleProvider:
    name = "openai_compat"

    def __init__(self, base_url: str | None, api_key: str | None, model: str | None, timeout: float = 120, name: str = "openai_compat"):
        self.name = name
        if not base_url or not model:
            raise NotConfigured("Base URL and model are required for an OpenAI-compatible provider.")
        try:
            httpx.URL(base_url)
        except httpx.InvalidURL:
            raise NotConfigured("The base URL is not valid. Fix it in AI settings.") from None
        self.base, self.model, self.timeout = base_url.rstrip("/"), model, timeout
        self._headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}  # LM Studio / vLLM run keyless
        self._json_schema_ok = True

    def _check(self, r: httpx.Response, *, allow_schema_fallback: bool = False) -> None:
        # Gemini uses 400 for both invalid keys and unsupported schemas. Check auth before downgrading.
        bad_key = False
        if self.name == "gemini" and r.status_code == 400:
            error = r.text.lower()
            bad_key = any(marker in error for marker in ("api_key_invalid", "api key not valid", "invalid api key", "api key is invalid"))
        if r.status_code in (401, 403) or bad_key:
            raise NotAuthenticated("The endpoint rejected the API key.")
        if r.status_code == 429:
            raise RateLimited("Provider rate limit", retry_after(r))
        if allow_schema_fallback and r.status_code in (400, 404, 422):
            return
        if r.status_code >= 400:
            raise http_error(r.status_code, f"Provider returned HTTP {r.status_code}.")

    async def _chat(self, client: httpx.AsyncClient, messages: list[dict]) -> str:
        def body(fmt: dict) -> dict:
            return {"model": self.model, "messages": messages, "temperature": 0, "response_format": fmt}

        if self._json_schema_ok:
            fmt = {"type": "json_schema", "json_schema": {"name": "classifications", "schema": response_schema()}}
            r = await client.post(f"{self.base}/chat/completions", json=body(fmt), headers=self._headers)
            self._check(r, allow_schema_fallback=True)
            if not r.is_error:
                return self._content(r)
            self._json_schema_ok = False
        # json_object guarantees JSON but not shape: the schema goes in the prompt, Pydantic enforces it afterwards.
        hint = f"Respond with a single JSON object matching this JSON Schema:\n{response_schema()}"
        system = messages[0] | {"content": f"{messages[0]['content']}\n\n{hint}"}
        messages = [system, *messages[1:]]
        r = await client.post(f"{self.base}/chat/completions", json=body({"type": "json_object"}), headers=self._headers)
        self._check(r)
        return self._content(r)

    @staticmethod
    def _content(r: httpx.Response) -> str:
        message = "Provider returned an unexpected response shape."
        try:
            payload = r.json()
        except ValueError:  # a web page or a redirect: this is not the API
            raise ProviderUnavailable(message) from None
        try:
            return payload["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError, TypeError):
            # OpenRouter reports a failure after accepting a request as a 200 that holds only an error code.
            error = payload.get("error") if isinstance(payload, dict) else None
            code = error.get("code") if isinstance(error, dict) else None
            raise (http_error(code, message) if isinstance(code, int) else ProviderError(message)) from None

    async def classify_batch(self, posts: list[PostView], prefs: UserPrefs) -> list[ClassificationOut]:
        if not posts:
            return []
        base = [{"role": "system", "content": system_prompt()}, {"role": "user", "content": user_payload(posts, prefs)}]
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                return await ask_with_repair(lambda m: self._chat(client, m), base, posts)
        except httpx.HTTPError as e:
            raise ProviderUnavailable(f"Could not reach the provider ({type(e).__name__}).") from None

    async def read_image(self, data: bytes, mime: str) -> str:
        url = f"data:{mime};base64,{base64.b64encode(data).decode()}"
        content = [{"type": "text", "text": IMAGE_PROMPT}, {"type": "image_url", "image_url": {"url": url}}]
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                r = await client.post(f"{self.base}/chat/completions", headers=self._headers,
                                      json={"model": self.model, "messages": [{"role": "user", "content": content}], "temperature": 0})
        except (httpx.HTTPError, httpx.InvalidURL) as e:
            raise ProviderUnavailable(f"Could not reach the provider ({type(e).__name__}).") from None
        self._check(r)
        return self._content(r).strip()

    async def health(self) -> ProviderStatus:
        s = ProviderStatus(provider=self.name, ok=False, installed=True)
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                if self.name == "openrouter":  # its model list is public, so it says nothing about the key
                    r = await client.get(f"{self.base}/key", headers=self._headers)
                    if r.status_code in (401, 403):
                        return s.model_copy(update={"authenticated": False, "message": "The endpoint rejected the API key."})
                r = await client.get(f"{self.base}/models", headers=self._headers)
        except httpx.HTTPError as e:
            return s.model_copy(update={"installed": False, "message": f"Could not reach {self.base} ({type(e).__name__}).",
                                        "hint": "Check the base URL and that the server is running."})
        if r.status_code in (401, 403) or (self.name == "gemini" and r.status_code == 400):
            return s.model_copy(update={"authenticated": False, "message": "The endpoint rejected the API key."})
        if r.status_code >= 400:  # some servers have no /models: reachable is the best we can say
            return s.model_copy(update={"ok": True, "message": f"Endpoint reachable (no model list, HTTP {r.status_code})."})
        try:
            ids = {name.removeprefix("models/") for name in model_names(r.json(), "data", "id")}
        except ValueError:
            return s.model_copy(update={"message": "The endpoint returned an invalid model list."})
        if ids and self.model not in ids:
            return s.model_copy(update={"authenticated": True, "model_available": False, "message": f"Model '{self.model}' not listed by the endpoint."})
        return s.model_copy(update={"ok": True, "authenticated": True, "model_available": True, "message": f"Endpoint ready (model {self.model})."})
