"""Explicitly opted-in Gemini adapter; transcripts leave the local system."""

import math
import re

import httpx

from .base import ProviderError, credential_fingerprint, post_json


class GeminiLLM:
    def __init__(
        self, api_key: str, model: str, *, timeout_sec: float,
        allow_external: bool = False, client: httpx.AsyncClient | None = None,
    ) -> None:
        # Check policy before constructing an HTTP client or touching the network.
        if not allow_external:
            raise ProviderError("external_llm_disabled")
        if not api_key.strip() or not re.fullmatch(r"[A-Za-z0-9_.-]+", model):
            raise ValueError("Gemini requires an explicit key and model")
        if not math.isfinite(timeout_sec) or timeout_sec <= 0:
            raise ValueError("Invalid Gemini timeout")
        self.model = model
        self.timeout_sec = timeout_sec
        self._api_key = api_key
        self._client = client or httpx.AsyncClient(timeout=timeout_sec)
        self.limiter_key = credential_fingerprint("gemini", api_key)

    async def complete_json(self, system: str, user: str, json_schema: dict) -> str:
        body = await post_json(
            self._client,
            f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent",
            headers={"x-goog-api-key": self._api_key},
            timeout=self.timeout_sec,
            json={
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": [{"text": user}]}],
                "generationConfig": {
                    "temperature": 0,
                    "responseMimeType": "application/json",
                    "responseJsonSchema": json_schema,
                },
            },
        )
        candidates = body.get("candidates")
        if not isinstance(candidates, list) or not candidates or not isinstance(candidates[0], dict):
            raise ProviderError("provider_incomplete", retryable=True)
        candidate = candidates[0]
        if candidate.get("finishReason") != "STOP":
            raise ProviderError("provider_incomplete", retryable=True)
        content = candidate.get("content")
        parts = content.get("parts") if isinstance(content, dict) else None
        if not isinstance(parts, list):
            raise ProviderError("provider_empty_response", retryable=True)
        text = "".join(
            part["text"] for part in parts
            if isinstance(part, dict) and not part.get("thought") and isinstance(part.get("text"), str)
        )
        if not text.strip():
            raise ProviderError("provider_empty_response", retryable=True)
        return text

    async def aclose(self) -> None:
        await self._client.aclose()

    async def probe(self, *, timeout_sec: float = 10.0) -> bool:
        body = await post_json(
            self._client,
            f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent",
            headers={"x-goog-api-key": self._api_key}, timeout=timeout_sec,
            json={"contents": [{"role": "user", "parts": [{"text": "Reply OK."}]}],
                  "generationConfig": {"temperature": 0, "maxOutputTokens": 16}},
        )
        candidates = body.get("candidates", [])
        if not isinstance(candidates, list) or not candidates or not isinstance(candidates[0], dict):
            return False
        content = candidates[0].get("content")
        parts = content.get("parts", []) if isinstance(content, dict) else []
        text = "".join(part["text"] for part in parts if isinstance(part, dict)
                       and not part.get("thought") and isinstance(part.get("text"), str))
        return candidates[0].get("finishReason") == "STOP" and text.strip().rstrip(".! ").upper() == "OK"
