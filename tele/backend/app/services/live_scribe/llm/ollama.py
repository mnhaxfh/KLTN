"""Ollama adapter using Tele's supplied URL, model, and thinking setting."""

import math
from collections.abc import Awaitable, Callable

import httpx

from .base import ProviderError, credential_fingerprint, post_json


def normalize_ollama_url(url: str) -> str:
    normalized = url.rstrip("/")
    return normalized if normalized.endswith("/api/chat") else normalized + "/api/chat"


class OllamaLLM:
    def __init__(
        self, url: str, model: str, *, timeout_sec: float,
        think: bool = False, client: httpx.AsyncClient | None = None,
        url_resolver: Callable[[], Awaitable[str]] | None = None,
    ) -> None:
        if not math.isfinite(timeout_sec) or timeout_sec <= 0 or not model.strip():
            raise ValueError("Invalid Ollama timeout or model")
        parsed = httpx.URL(normalize_ollama_url(url))
        if parsed.scheme not in ("http", "https") or not parsed.host or parsed.query or parsed.fragment:
            raise ValueError("Invalid Ollama URL")
        self.url = str(parsed)
        self.model = model
        self.timeout_sec = timeout_sec
        self.think = think
        self._url_resolver = url_resolver
        self._client = client or httpx.AsyncClient(timeout=timeout_sec)
        # Keyless servers share a budget independently of the requested model.
        server = str(parsed.copy_with(username="", password="", path=parsed.path[:-len("/api/chat")]))
        self.limiter_key = credential_fingerprint("ollama", server)

    async def complete_json(self, system: str, user: str, json_schema: dict) -> str:
        url = normalize_ollama_url(await self._url_resolver()) if self._url_resolver else self.url
        body = await post_json(self._client, url, timeout=self.timeout_sec, json={
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "stream": False,
            "format": json_schema,
            "think": self.think,
            "options": {"temperature": 0},
        })
        if body.get("done") is not True or body.get("done_reason") == "length":
            raise ProviderError("provider_incomplete", retryable=True)
        message = body.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str) or not content.strip():
            raise ProviderError("provider_empty_response", retryable=True)
        return content

    async def aclose(self) -> None:
        await self._client.aclose()

    async def probe(self, *, timeout_sec: float = 10.0) -> bool:
        url = normalize_ollama_url(await self._url_resolver()) if self._url_resolver else self.url
        body = await post_json(self._client, url, timeout=timeout_sec, json={
            "model": self.model, "messages": [{"role": "user", "content": "Reply OK."}],
            "stream": False, "think": False, "options": {"temperature": 0, "num_predict": 16},
        })
        message = body.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        return body.get("done") is True and isinstance(content, str) and content.strip().rstrip(".! ").upper() == "OK"
