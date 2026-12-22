from __future__ import annotations

import base64

import anthropic
import httpx2  # the SDK's transport: its InvalidURL is not wrapped in AnthropicError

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
    SchemaError,
    UserPrefs,
    http_error,
    response_schema,
    system_prompt,
    user_payload,
    validate_results,
)

DEFAULT_MODEL = "claude-haiku-5-5"
TOOL = "submit_classifications"


class AnthropicAPIProvider:
    name = "anthropic"

    def __init__(self, api_key: str | None, model: str = DEFAULT_MODEL, timeout: float = 120, base_url: str | None = None, http_client=None):
        if not api_key:
            raise NotConfigured("No Anthropic API key stored. Add one in AI settings.")
        self.model = model or DEFAULT_MODEL
        try:
            self._client = anthropic.AsyncAnthropic(api_key=api_key, timeout=timeout, max_retries=0, base_url=base_url or None,
                                                    http_client=http_client)
        except httpx2.InvalidURL:  # the SDK parses the base URL eagerly, before any request
            raise NotConfigured("The base URL is not valid. Fix it in AI settings.") from None

    @staticmethod
    def _map(e: Exception) -> ProviderError:
        # Never interpolate str(e) or request data: keep errors free of keys and post text.
        if isinstance(e, anthropic.AuthenticationError | anthropic.PermissionDeniedError):
            return NotAuthenticated("Anthropic rejected the API key.")
        if isinstance(e, anthropic.RateLimitError):
            ra = e.response.headers.get("retry-after")
            return RateLimited("Anthropic rate limit", float(ra) if ra and ra.replace(".", "", 1).isdigit() else None)
        if isinstance(e, anthropic.NotFoundError):
            return ProviderUnavailable("Anthropic model or endpoint not found.")
        if isinstance(e, anthropic.APIStatusError):
            return http_error(e.status_code, f"Anthropic API error (HTTP {e.status_code}).")
        return ProviderUnavailable(f"Could not reach the Anthropic API ({type(e).__name__}).")

    async def classify_batch(self, posts: list[PostView], prefs: UserPrefs) -> list[ClassificationOut]:
        if not posts:
            return []
        try:
            msg = await self._client.messages.create(
                model=self.model, max_tokens=4096, system=system_prompt(),
                messages=[{"role": "user", "content": user_payload(posts, prefs)}],
                tools=[{"name": TOOL, "description": "Submit the classification of every post.", "input_schema": response_schema()}],
                tool_choice={"type": "tool", "name": TOOL},
            )
        except anthropic.AnthropicError as e:
            raise self._map(e) from None
        block = next((b for b in msg.content if b.type == "tool_use" and b.name == TOOL), None)
        if block is None:
            raise SchemaError("model did not call the classification tool")
        return validate_results(block.input, posts)

    async def read_image(self, data: bytes, mime: str) -> str:
        source = {"type": "base64", "media_type": mime, "data": base64.b64encode(data).decode()}
        try:
            msg = await self._client.messages.create(
                model=self.model, max_tokens=1024,
                messages=[{"role": "user", "content": [{"type": "image", "source": source}, {"type": "text", "text": IMAGE_PROMPT}]}])
        except anthropic.AnthropicError as e:
            raise self._map(e) from None
        return "\n".join(b.text for b in msg.content if b.type == "text").strip()

    async def health(self) -> ProviderStatus:
        s = ProviderStatus(provider=self.name, ok=False, installed=True)
        try:
            await self._client.models.retrieve(self.model)
        except anthropic.NotFoundError:
            return s.model_copy(update={"authenticated": True, "model_available": False, "message": f"Model '{self.model}' is not available to this key."})
        except anthropic.AnthropicError as e:
            err = self._map(e)
            return s.model_copy(update={"authenticated": False if isinstance(err, NotAuthenticated) else None, "message": str(err)})
        return s.model_copy(update={"ok": True, "authenticated": True, "model_available": True, "message": f"Anthropic API ready (model {self.model})."})
