from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from .anthropic_api import AnthropicAPIProvider
from .base import LLMProvider, NotConfigured, UserPrefs
from .claude_cli import ClaudeCodeCLIProvider
from .null import NullProvider
from .ollama import OllamaProvider
from .openai_compat import OpenAICompatibleProvider
from .secrets_store import SecretStore, SecretStoreError

ProviderName = Literal["off", "claude_cli", "anthropic", "openai_compat", "gemini", "openrouter", "ollama"]

# Hosted presets: (base URL, default model). The URL is fixed so a stored key only ever goes to its own service.
HOSTED = {
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "gemini-3.5-flash-lite"),
    "openrouter": ("https://openrouter.ai/api/v1", "openrouter/auto"),
}


class LLMSettings(BaseModel):
    """Non-secret settings only: this is what lands in the SQLite settings table."""

    provider: ProviderName = "off"
    model: str = Field("", max_length=128)
    base_url: str = Field("", max_length=512)
    batch_size: int = Field(30, ge=1, le=100)
    priority_threshold: int = Field(3, ge=1, le=5)
    confidence_threshold: float = Field(0.6, ge=0, le=1)
    max_batches_per_hour: int = Field(20, ge=0, le=1000, description="0 = unlimited")
    timeout_seconds: int = Field(120, ge=5, le=900)
    prefs: UserPrefs = Field(default_factory=UserPrefs)

    @field_validator("base_url")
    @classmethod
    def _url(cls, v: str) -> str:
        if v and not v.startswith(("http://", "https://")):
            raise ValueError("base_url must start with http:// or https://")
        return v


def _key(secrets: SecretStore, provider: str) -> str | None:
    try:
        return secrets.get(provider)
    except SecretStoreError as e:  # a ProviderError, so callers report it and back off instead of crashing
        raise NotConfigured(f"Could not read the API key: {e}.") from None


def build_provider(s: LLMSettings, secrets: SecretStore) -> LLMProvider:
    t = s.timeout_seconds
    match s.provider:
        case "off":
            return NullProvider()
        case "claude_cli":
            return ClaudeCodeCLIProvider(model=s.model or "haiku", timeout=t)
        case "anthropic":
            return AnthropicAPIProvider(api_key=_key(secrets, "anthropic"), model=s.model, timeout=t, base_url=s.base_url or None)
        case "openai_compat":
            return OpenAICompatibleProvider(base_url=s.base_url, api_key=_key(secrets, "openai_compat"), model=s.model, timeout=t)
        case "gemini" | "openrouter":
            base, model = HOSTED[s.provider]
            if not (key := _key(secrets, s.provider)):
                raise NotConfigured("Store an API key for this provider first.")
            return OpenAICompatibleProvider(base_url=base, api_key=key, model=s.model or model, timeout=t, name=s.provider)
        case "ollama":
            return OllamaProvider(base_url=s.base_url or None, model=s.model or None, timeout=max(t, 300))
    raise NotConfigured(f"unknown provider {s.provider}")
