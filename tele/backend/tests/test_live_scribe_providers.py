"""Offline HTTP contracts using synthetic data; no real provider requests."""

import json
import unittest
from datetime import datetime, timezone
from email.utils import format_datetime
from unittest.mock import patch

import httpx

from app.services.live_scribe.llm.base import ProviderError, ProviderUnavailable, QuotaDeferred, retry_delay
from app.services.live_scribe.llm.gemini import GeminiLLM
from app.services.live_scribe.llm.ollama import OllamaLLM


SCHEMA = {"type": "object", "properties": {"fields": {"type": "object"}}, "additionalProperties": False}


class ProviderTests(unittest.IsolatedAsyncioTestCase):
    def client(self, handler):
        return httpx.AsyncClient(transport=httpx.MockTransport(handler))

    async def test_ollama_uses_tele_url_model_think_and_schema(self):
        seen = []
        def handle(request):
            seen.append(request)
            payload = json.loads(request.content)
            self.assertEqual(request.url.path, "/api/chat")
            self.assertEqual(payload["model"], "synthetic-model")
            self.assertIs(payload["think"], False)
            self.assertIs(payload["stream"], False)
            self.assertEqual(payload["format"], SCHEMA)
            self.assertEqual(payload["messages"], [{"role": "system", "content": "policy"}, {"role": "user", "content": "fake input"}])
            self.assertEqual(request.extensions["timeout"]["read"], 7)
            return httpx.Response(200, json={"done": True, "message": {"content": "{}"}})
        llm = OllamaLLM("http://ollama.invalid:11434/api/chat/", "synthetic-model", timeout_sec=7, client=self.client(handle))
        try:
            self.assertEqual(await llm.complete_json("policy", "fake input", SCHEMA), "{}")
            self.assertEqual(len(seen), 1)
        finally:
            await llm.aclose()

    async def test_ollama_resolver_is_injected_and_chat_path_not_duplicated(self):
        def handle(request):
            self.assertEqual(str(request.url), "http://resolved.invalid:11434/api/chat")
            self.assertIs(json.loads(request.content)["think"], True)
            return httpx.Response(200, json={"done": True, "message": {"content": "{}"}})
        async def resolve():
            return "http://resolved.invalid:11434/api/chat"
        llm = OllamaLLM("http://localhost:11434", "fake-model", timeout_sec=7, think=True,
                        url_resolver=resolve, client=self.client(handle))
        try:
            await llm.complete_json("policy", "synthetic", SCHEMA)
        finally:
            await llm.aclose()

    async def test_ollama_rejects_incomplete_empty_or_bad_envelope(self):
        for body in ({"done": False}, {"done": True, "done_reason": "length"}, {"done": True, "message": {"content": " "}}, [], {"done": True, "message": []}):
            with self.subTest(body=body):
                llm = OllamaLLM("http://ollama.invalid", "fake-model", timeout_sec=7,
                                client=self.client(lambda request: httpx.Response(200, json=body)))
                try:
                    with self.assertRaises(ProviderError) as error:
                        await llm.complete_json("policy", "synthetic", SCHEMA)
                    self.assertTrue(error.exception.retryable)
                finally:
                    await llm.aclose()

    async def test_gemini_disabled_before_http_client_construction(self):
        with patch("app.services.live_scribe.llm.gemini.httpx.AsyncClient") as client:
            with self.assertRaises(ProviderError) as error:
                GeminiLLM("fake-key", "fake-model", timeout_sec=7)
            self.assertEqual(error.exception.code, "external_llm_disabled")
            client.assert_not_called()

    async def test_gemini_explicit_schema_and_complete_text_only(self):
        def handle(request):
            self.assertEqual(request.headers["x-goog-api-key"], "synthetic-key")
            self.assertEqual(request.url.path, "/v1beta/models/synthetic-model:generateContent")
            self.assertNotIn("synthetic-key", str(request.url))
            payload = json.loads(request.content)
            self.assertEqual(payload["generationConfig"]["responseJsonSchema"], SCHEMA)
            self.assertEqual(payload["generationConfig"]["responseMimeType"], "application/json")
            return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": [
                {"thought": True, "text": "not an output"}, {"text": "{"}, {"text": "}"},
            ]}}]})
        llm = GeminiLLM("synthetic-key", "synthetic-model", timeout_sec=7, allow_external=True, client=self.client(handle))
        try:
            self.assertEqual(await llm.complete_json("policy", "synthetic", SCHEMA), "{}")
        finally:
            await llm.aclose()

    async def test_gemini_rejects_blocked_truncated_empty_and_malformed_candidates(self):
        bodies = [
            {"candidates": []}, {"candidates": [None]}, {"candidates": [{"finishReason": "MAX_TOKENS"}]},
            {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"thought": True, "text": "reasoning"}]}}]},
            {"candidates": [{"finishReason": "STOP", "content": []}]},
        ]
        for body in bodies:
            with self.subTest(body=body):
                llm = GeminiLLM("fake-key", "fake-model", timeout_sec=7, allow_external=True,
                                client=self.client(lambda request: httpx.Response(200, json=body)))
                try:
                    with self.assertRaises(ProviderError):
                        await llm.complete_json("policy", "synthetic", SCHEMA)
                finally:
                    await llm.aclose()

    async def test_429_is_typed_deferred_and_never_retried_by_adapter(self):
        count = 0
        def handle(request):
            nonlocal count
            count += 1
            return httpx.Response(429, headers={"Retry-After": "9"}, json={"error": {"message": "sensitive-test-body synthetic-key", "details": [
                {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "12.5s"},
            ]}})
        llm = GeminiLLM("synthetic-key", "fake-model", timeout_sec=7, allow_external=True, client=self.client(handle))
        try:
            with self.assertRaises(QuotaDeferred) as error:
                await llm.complete_json("policy", "synthetic transcript", SCHEMA)
            self.assertEqual(error.exception.delay_seconds, 12.5)
            self.assertEqual(count, 1)
            self.assertNotIn("synthetic-key", str(error.exception))
            self.assertNotIn("sensitive-test-body", str(error.exception))
        finally:
            await llm.aclose()

    async def test_ollama_429_without_retry_hint_defers_without_immediate_retry(self):
        count = 0
        def handle(request):
            nonlocal count
            count += 1
            return httpx.Response(429, text="private provider body")
        llm = OllamaLLM("http://ollama.invalid", "fake-model", timeout_sec=7, client=self.client(handle))
        try:
            with self.assertRaises(QuotaDeferred) as error:
                await llm.complete_json("policy", "synthetic", SCHEMA)
            self.assertIsNone(error.exception.delay_seconds)
            self.assertEqual(count, 1)
        finally:
            await llm.aclose()

    async def test_transport_and_http_errors_have_safe_categories(self):
        for kind, retryable, expected in (("timeout", True, "provider_timeout"), ("transport", True, "provider_transport"), (503, False, "provider_unavailable"), (401, False, "provider_http_error"), (403, False, "provider_http_error"), (200, True, "provider_invalid_envelope")):
            with self.subTest(kind=kind):
                def handle(request):
                    if kind == "timeout":
                        raise httpx.ReadTimeout("sensitive synthetic input", request=request)
                    if kind == "transport":
                        raise httpx.ConnectError("sensitive synthetic input", request=request)
                    return httpx.Response(kind, text="sensitive synthetic input")
                llm = OllamaLLM("http://ollama.invalid", "fake-model", timeout_sec=7, client=self.client(handle))
                try:
                    with self.assertRaises(ProviderError) as error:
                        await llm.complete_json("policy", "synthetic", SCHEMA)
                    self.assertEqual(str(error.exception), expected)
                    self.assertEqual(error.exception.retryable, retryable)
                    self.assertIsNone(error.exception.__cause__)
                finally:
                    await llm.aclose()

    async def test_transient_server_errors_are_deferred_once_by_both_adapters(self):
        for status in (500, 502, 503, 504):
            for provider in ("gemini", "ollama"):
                with self.subTest(status=status, provider=provider):
                    seen = []
                    def handle(request):
                        seen.append(request)
                        return httpx.Response(status, headers={"Retry-After": "17"},
                                              json={"error": {"message": "SYNTHETIC_SECRET"}})
                    client = self.client(handle)
                    llm = (GeminiLLM("fake-key", "fake-model", timeout_sec=7, allow_external=True, client=client)
                           if provider == "gemini" else OllamaLLM("http://ollama.invalid", "fake-model", timeout_sec=7, client=client))
                    try:
                        with self.assertRaises(ProviderUnavailable) as caught:
                            await llm.complete_json("policy", "fake conversation", SCHEMA)
                        self.assertEqual(caught.exception.code, "provider_unavailable")
                        self.assertEqual(caught.exception.delay_seconds, 17)
                        self.assertEqual(len(seen), 1)
                        self.assertNotIn("SYNTHETIC_SECRET", str(caught.exception))
                    finally:
                        await llm.aclose()

    async def test_limiter_identity_ignores_model_but_separates_credentials_and_servers(self):
        client = self.client(lambda request: httpx.Response(200))
        a = GeminiLLM("fake-key-a", "model-a", timeout_sec=7, allow_external=True, client=client)
        b = GeminiLLM("fake-key-a", "model-b", timeout_sec=7, allow_external=True, client=client)
        c = GeminiLLM("fake-key-b", "model-a", timeout_sec=7, allow_external=True, client=client)
        x = OllamaLLM("http://host.invalid:11434", "model-a", timeout_sec=7, client=client)
        y = OllamaLLM("http://host.invalid:11434/api/chat", "model-b", timeout_sec=7, client=client)
        z = OllamaLLM("http://other.invalid:11434", "model-a", timeout_sec=7, client=client)
        try:
            self.assertEqual(a.limiter_key, b.limiter_key)
            self.assertNotEqual(a.limiter_key, c.limiter_key)
            self.assertNotIn("fake-key-a", a.limiter_key)
            self.assertEqual(x.limiter_key, y.limiter_key)
            self.assertNotEqual(x.limiter_key, z.limiter_key)
        finally:
            await client.aclose()


class RetryDelayTests(unittest.TestCase):
    def test_retry_after_seconds_and_http_date(self):
        self.assertEqual(retry_delay(httpx.Response(429, headers={"Retry-After": "3.5"})), 3.5)
        at = format_datetime(datetime.fromtimestamp(1007, timezone.utc), usegmt=True)
        self.assertEqual(retry_delay(httpx.Response(429, headers={"Retry-After": at}), now=1000), 7)
        self.assertEqual(retry_delay(httpx.Response(429, headers={"Retry-After": at}), now=2000), 0)

    def test_invalid_delay_falls_back_to_none(self):
        for value in ("not-a-date", "-1", "NaN", "Infinity"):
            with self.subTest(value=value):
                self.assertIsNone(retry_delay(httpx.Response(429, headers={"Retry-After": value})))

    def test_retry_info_object_and_invalid_envelopes(self):
        body = {"error": {"details": [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": {"seconds": "4", "nanos": 500_000_000}}]}}
        self.assertEqual(retry_delay(httpx.Response(429, json=body)), 4.5)
        for body in ([], {"error": []}, {"error": {"details": {}}}, {"error": {"details": [None, {"@type": "unknown", "retryDelay": "5s"}]}}):
            self.assertIsNone(retry_delay(httpx.Response(429, json=body)))
