"""Opt-in Chat Completions adapter; scheduling and clinical guards stay in the engine."""

import math
import re

import httpx

from .base import (
    ProviderError, StructuredOutputUnsupported, credential_fingerprint, post_json,
)


class OpenAICompatibleLLM:
    # The engine's total deadline must defer just like an HTTP-client timeout.
    defer_timeouts = True

    def __init__(
        self, base_url: str, api_key: str, model: str, *, provider: str,
        timeout_sec: float, allow_external: bool = False,
        response_format: str = "auto", reasoning_effort: str = "low",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        if not allow_external:
            raise ProviderError("external_llm_disabled")
        if provider not in {"groq", "openai", "openai_compatible"}:
            raise ValueError("Invalid fallback provider")
        if response_format not in {"auto", "json_schema", "json_object"}:
            raise ValueError("Invalid fallback response format")
        if reasoning_effort not in {"", "none", "default", "minimal", "low", "medium", "high", "xhigh", "max"}:
            raise ValueError("Invalid fallback reasoning effort")
        if not math.isfinite(timeout_sec) or timeout_sec <= 0:
            raise ValueError("Invalid fallback timeout")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_./:-]{0,254}", model):
            raise ValueError("An explicit fallback model is required")
        if not api_key.strip() or any(ord(char) < 33 or ord(char) > 126 for char in api_key):
            raise ValueError("An explicit fallback credential is required")
        try:
            parsed = httpx.URL(base_url.strip())
        except httpx.InvalidURL:
            raise ValueError("Invalid fallback base URL") from None
        if (parsed.scheme not in {"http", "https"} or not parsed.host
                or parsed.username or parsed.password or parsed.query or parsed.fragment):
            raise ValueError("Invalid fallback base URL")
        path = parsed.path.rstrip("/")
        if not path.endswith("/chat/completions"):
            path += "/chat/completions"
        self.url = str(parsed.copy_with(path=path))
        self.provider = provider
        self.model = model
        self.timeout_sec = timeout_sec
        self.response_format = response_format
        self.reasoning_effort = reasoning_effort
        self._json_mode = response_format == "json_object"
        self._api_key = api_key
        self._client = client or httpx.AsyncClient(timeout=timeout_sec)
        # Same endpoint/key shares quota across models and provider labels.
        self.limiter_key = credential_fingerprint("openai_compatible", self.url + "\n" + api_key)

    async def complete_json(self, system: str, user: str, json_schema: dict) -> str:
        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "stream": False,
            "response_format": ({"type": "json_object"} if self._json_mode else {
                "type": "json_schema", "json_schema": {
                    "name": "live_scribe", "strict": True, "schema": json_schema,
                },
            }),
        }
        if self.reasoning_effort:
            payload["reasoning_effort"] = self.reasoning_effort
        if self.provider == "groq":
            payload["reasoning_format"] = "hidden"
        try:
            body = await post_json(
                self._client, self.url,
                headers={"Authorization": "Bearer " + self._api_key}, json=payload,
                timeout=self.timeout_sec, follow_redirects=False,
                defer_transient_errors=True,
                detect_unsupported_schema=self.response_format == "auto" and not self._json_mode,
            )
        except StructuredOutputUnsupported:
            # No hidden second HTTP request: the existing engine owns the retry,
            # timeout and limiter reservation, including capability negotiation.
            self._json_mode = True
            raise
        choices = body.get("choices")
        if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
            raise ProviderError("provider_incomplete", retryable=True)
        choice = choices[0]
        if choice.get("finish_reason") != "stop":
            raise ProviderError("provider_incomplete", retryable=True)
        message = choice.get("message")
        if not isinstance(message, dict):
            raise ProviderError("provider_invalid_envelope", retryable=True)
        if message.get("refusal"):
            raise ProviderError("provider_refused")
        content = message.get("content")
        if not isinstance(content, str) or not content.strip():
            raise ProviderError("provider_empty_response", retryable=True)
        # Preserve the raw output. parse_update and ground_update remain the only
        # clinical validation/acceptance path, exactly as for Gemini and Ollama.
        return content

    async def aclose(self) -> None:
        await self._client.aclose()
