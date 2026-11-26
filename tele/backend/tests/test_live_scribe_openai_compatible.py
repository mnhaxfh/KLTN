"""Fallback adapter HTTP contracts and existing-engine integration; mock network only."""

import asyncio
from contextlib import redirect_stderr
from io import StringIO
import json
import logging
import os
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import httpx
from pydantic import SecretStr, ValidationError

from app.services.live_scribe.factory import create_fallback_provider, create_provider
from app.services.live_scribe.llm.base import ProviderError, ProviderUnavailable, StructuredOutputUnsupported
from app.services.live_scribe.llm.openai_compatible import OpenAICompatibleLLM
from app.services.live_scribe.prompts import SYSTEM_PROMPT
from app.services.live_scribe.schema import response_schema
from tests import test_live_scribe_core as helpers


def wire_response(**values):
    body = json.loads(helpers.response(**values))
    return json.dumps({**body["fields"], "suggested_questions": body["suggested_questions"]}, ensure_ascii=False)


def completion(content=None, **message_changes):
    return {"choices": [{"finish_reason": "stop", "message": {
        "role": "assistant", "content": content if content is not None else wire_response(),
        **message_changes,
    }}]}


class AdapterCase(unittest.IsolatedAsyncioTestCase):
    def adapter(self, handler, **changes):
        options = dict(base_url="https://provider.invalid/v1", api_key="synthetic-key",
                       model="synthetic-model", provider="openai_compatible", timeout_sec=7,
                       allow_external=True)
        options.update(changes)
        if "client" not in options:
            options["client"] = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        llm = OpenAICompatibleLLM(**options)
        self.addAsyncCleanup(llm.aclose)
        return llm


class CompatibleAdapterTests(AdapterCase):
    async def test_groq_and_openai_share_adapter_with_explicit_urls_models_and_reasoning(self):
        for provider, url, model in (
            ("groq", "https://api.groq.com/openai/v1/", "openai/gpt-oss-120b"),
            ("openai", "https://api.openai.com/v1", "gpt-6-luna"),
        ):
            with self.subTest(provider=provider):
                requests = []
                def handle(request):
                    requests.append(request)
                    payload = json.loads(request.content)
                    self.assertEqual(str(request.url), url.rstrip("/") + "/chat/completions")
                    self.assertEqual(request.headers["Authorization"], "Bearer synthetic-key")
                    self.assertNotIn("synthetic-key", str(request.url))
                    self.assertEqual(payload["model"], model)
                    self.assertEqual(payload["messages"], [
                        {"role": "system", "content": SYSTEM_PROMPT},
                        {"role": "user", "content": "synthetic JSON input"},
                    ])
                    self.assertEqual(payload["response_format"], {"type": "json_schema", "json_schema": {
                        "name": "live_scribe", "strict": True, "schema": response_schema(),
                    }})
                    self.assertFalse(payload["stream"])
                    self.assertEqual(payload["reasoning_effort"], "low")
                    self.assertEqual(payload.get("reasoning_format"), "hidden" if provider == "groq" else None)
                    self.assertEqual(request.extensions["timeout"]["read"], 7)
                    return httpx.Response(200, json=completion())
                llm = self.adapter(handle, provider=provider, base_url=url, model=model)
                self.assertEqual(await llm.complete_json(SYSTEM_PROMPT, "synthetic JSON input", response_schema()), wire_response())
                self.assertEqual(len(requests), 1)

    async def test_json_mode_and_optional_reasoning_are_env_selectable_without_prompt_changes(self):
        for effort in ("", "none"):
            with self.subTest(effort=effort):
                def handle(request):
                    payload = json.loads(request.content)
                    self.assertEqual(payload["response_format"], {"type": "json_object"})
                    self.assertEqual(payload["messages"][1]["content"], "same JSON prompt")
                    self.assertEqual(payload.get("reasoning_effort"), effort or None)
                    return httpx.Response(200, json=completion())
                llm = self.adapter(handle, response_format="json_object", reasoning_effort=effort,
                                   base_url="https://provider.invalid/v1/chat/completions/")
                await llm.complete_json(SYSTEM_PROMPT, "same JSON prompt", response_schema())

    async def test_auto_downgrade_needs_explicit_capability_error_and_next_reserved_attempt(self):
        for status in (400, 422):
            with self.subTest(status=status):
                formats = []
                def handle(request):
                    formats.append(json.loads(request.content)["response_format"]["type"])
                    if len(formats) == 1:
                        return httpx.Response(status, json={"error": {
                            "param": "response_format", "code": "unsupported_value", "message": "private body",
                        }})
                    return httpx.Response(200, json=completion())
                llm = self.adapter(handle)
                with self.assertRaises(StructuredOutputUnsupported):
                    await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
                self.assertEqual(formats, ["json_schema"])
                await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
                await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
                self.assertEqual(formats, ["json_schema", "json_object", "json_object"])

    async def test_invalid_schema_auth_and_malformed_errors_never_downgrade(self):
        for status, error in (
            (400, {"param": "response_format", "code": "invalid_json_schema"}),
            (400, {"param": "reasoning_effort", "code": "unsupported_value"}),
            (400, {"param": [], "code": {}}),
            (401, {"param": "response_format", "code": "unsupported_value"}),
        ):
            with self.subTest(status=status, error=error):
                formats = []
                def handle(request):
                    formats.append(json.loads(request.content)["response_format"]["type"])
                    return httpx.Response(status, json={"error": error})
                llm = self.adapter(handle)
                for _ in range(2):
                    with self.assertRaises(ProviderError) as caught:
                        await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
                    self.assertEqual(caught.exception.code, "provider_http_error")
                self.assertEqual(formats, ["json_schema", "json_schema"])

    async def test_forced_schema_mode_never_negotiates(self):
        llm = self.adapter(lambda request: httpx.Response(400, json={"error": {
            "param": "response_format", "code": "unsupported_value",
        }}), response_format="json_schema")
        with self.assertRaises(ProviderError) as caught:
            await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
        self.assertEqual(caught.exception.code, "provider_http_error")

    async def test_incomplete_refused_empty_or_malformed_responses_are_safe_errors(self):
        for body, code in (
            ([], "provider_invalid_envelope"),
            ({"choices": []}, "provider_incomplete"),
            ({"choices": [None]}, "provider_incomplete"),
            ({"choices": [{"finish_reason": "length"}]}, "provider_incomplete"),
            ({"choices": [{"finish_reason": "content_filter"}]}, "provider_incomplete"),
            ({"choices": [{"finish_reason": "stop", "message": []}]}, "provider_invalid_envelope"),
            (completion(" "), "provider_empty_response"),
            (completion("", reasoning="private reasoning"), "provider_empty_response"),
            (completion("{}", refusal="private refusal"), "provider_refused"),
        ):
            with self.subTest(code=code, body=body):
                llm = self.adapter(lambda request: httpx.Response(200, json=body))
                with self.assertRaises(ProviderError) as caught:
                    await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
                self.assertEqual(caught.exception.code, code)

    async def test_429_503_and_http_timeouts_defer_with_safe_reason_without_hidden_retry(self):
        for failure, reason in ((429, "provider_quota"), (503, "provider_unavailable"),
                                ("timeout", "provider_timeout")):
            with self.subTest(failure=failure):
                requests = []
                def handle(request):
                    requests.append(request)
                    if failure == "timeout":
                        raise httpx.ReadTimeout("synthetic-key private input", request=request)
                    return httpx.Response(failure, headers={"Retry-After": "17"},
                                          json={"error": {"message": "synthetic-key private input"}})
                llm = self.adapter(handle)
                with self.assertRaises(ProviderUnavailable) as caught:
                    await llm.complete_json(SYSTEM_PROMPT, "private input", response_schema())
                self.assertEqual(caught.exception.reason, reason)
                self.assertEqual(caught.exception.http_status, None if failure == "timeout" else failure)
                self.assertEqual(caught.exception.delay_seconds, None if failure == "timeout" else 17)
                self.assertEqual(len(requests), 1)
                self.assertNotIn("private input", str(caught.exception))
                self.assertNotIn("synthetic-key", str(caught.exception))

    async def test_transport_failure_retains_safe_existing_error_category(self):
        def handle(request):
            raise httpx.ConnectError("synthetic-key private input", request=request)
        llm = self.adapter(handle)
        with self.assertRaises(ProviderError) as caught:
            await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
        self.assertEqual(caught.exception.code, "provider_transport")
        self.assertTrue(caught.exception.retryable)

    async def test_redirects_never_forward_key_even_with_injected_redirecting_client(self):
        requests = []
        def handle(request):
            requests.append(request)
            return httpx.Response(307, headers={"Location": "https://other.invalid/collect"})
        client = httpx.AsyncClient(transport=httpx.MockTransport(handle), follow_redirects=True)
        llm = self.adapter(handle, client=client)
        with self.assertRaises(ProviderError):
            await llm.complete_json(SYSTEM_PROMPT, "synthetic", response_schema())
        self.assertEqual(len(requests), 1)

    async def test_logs_and_exception_traceback_do_not_contain_credentials_or_private_body(self):
        output = StringIO()
        handler = logging.StreamHandler(output)
        root = logging.getLogger()
        previous_level = root.level
        root.addHandler(handler)
        root.setLevel(logging.DEBUG)
        try:
            private_input = "private input"
            llm = self.adapter(lambda request: httpx.Response(401, json={"error": {
                "message": "synthetic-key private input",
            }}))
            with redirect_stderr(output):
                try:
                    await llm.complete_json(SYSTEM_PROMPT, private_input, response_schema())
                except ProviderError:
                    logging.getLogger(__name__).exception("safe adapter failure")
            self.assertIn("provider_http_error", output.getvalue())
            self.assertNotIn("synthetic-key", output.getvalue())
            self.assertNotIn("private input", output.getvalue())
        finally:
            root.removeHandler(handler)
            root.setLevel(previous_level)

    async def test_quota_identity_separates_endpoints_and_keys_but_not_models_or_labels(self):
        def handle(request):
            return httpx.Response(200, json=completion())
        a = self.adapter(handle)
        b = self.adapter(handle, provider="openai", model="other-model")
        c = self.adapter(handle, api_key="other-key")
        d = self.adapter(handle, base_url="https://other.invalid/v1")
        self.assertEqual(a.limiter_key, b.limiter_key)
        self.assertNotEqual(a.limiter_key, c.limiter_key)
        self.assertNotEqual(a.limiter_key, d.limiter_key)
        self.assertNotIn("synthetic-key", a.limiter_key)


class CompatibleEngineTests(AdapterCase):
    engine = helpers.ScribeEngineTests.engine

    async def test_schema_negotiation_retry_uses_engine_limiter_and_same_prompt(self):
        payloads = []
        def handle(request):
            payloads.append(json.loads(request.content))
            if len(payloads) == 1:
                return httpx.Response(400, json={"error": {"param": "response_format", "code": "unsupported_value"}})
            return httpx.Response(200, json=completion(wire_response(text="Đau răng")))
        llm = self.adapter(handle)
        engine = self.engine(llm)
        await engine.push_segment(helpers.segment("Tôi đau răng"))
        await engine.flush()
        self.assertEqual(engine.pending_count, 0)
        self.assertEqual(engine.state.trieu_chung[0].text, "Đau răng")
        self.assertEqual(len(payloads), 2)
        self.assertEqual(len(engine.limiter._requests[llm.limiter_key]), 2)
        first_prompt, retry_prompt = (entry["messages"][1]["content"] for entry in payloads)
        self.assertTrue(retry_prompt.startswith(first_prompt))

    async def test_same_role_source_and_replace_guards_apply_to_json_modes(self):
        for mode in ("json_schema", "json_object"):
            with self.subTest(mode=mode):
                outputs = [
                    wire_response(text="Đau răng bên phải"),
                    wire_response(text="Đau răng bên trái", operation="replace", target="I1", source="S2"),
                    wire_response(text="Chẩn đoán do bệnh nhân nói", field="chan_doan_so_bo", source="S3"),
                    wire_response(text="Nguồn không tồn tại", source="S999"),
                ]
                llm = self.adapter(lambda request: httpx.Response(200, json=completion(outputs.pop(0))), response_format=mode)
                engine = self.engine(llm)
                for sentence in ("Tôi đau răng bên phải", "Tôi sửa lại, đau bên trái", "Tôi tự chẩn đoán", "Tôi vẫn đau"):
                    await engine.push_segment(helpers.segment(sentence))
                    await engine.flush()
                self.assertEqual(engine.pending_count, 0)
                self.assertEqual([item.text for item in engine.state.trieu_chung], ["Đau răng bên trái"])
                self.assertEqual(engine.state.chan_doan_so_bo, [])

    async def test_invalid_output_keeps_old_draft_and_pending_segments(self):
        outputs = [wire_response(text="Đau răng"), "not-json", "[]"]
        llm = self.adapter(lambda request: httpx.Response(200, json=completion(outputs.pop(0))), response_format="json_object")
        engine = self.engine(llm)
        await engine.push_segment(helpers.segment())
        await engine.flush()
        before = engine.state
        await engine.push_segment(helpers.segment("Tôi vẫn đau"))
        await engine.flush()
        self.assertEqual(engine.state, before)
        self.assertEqual(engine.pending_count, 1)
        self.assertEqual(engine.snapshot.status, "error")
        self.assertEqual(engine.snapshot.error_code, "invalid_output")

    async def test_http_and_total_deadlines_keep_waiting_provider_and_pending_input(self):
        for failure in (429, 503, "http_timeout", "total_timeout"):
            with self.subTest(failure=failure):
                requests = []
                async def handle(request):
                    requests.append(request)
                    if failure == "http_timeout":
                        raise httpx.ReadTimeout("private input", request=request)
                    if failure == "total_timeout":
                        await asyncio.Event().wait()
                    return httpx.Response(failure, headers={"Retry-After": "17"})
                llm = self.adapter(handle)
                engine = self.engine(llm, request_timeout_sec=0.02)
                await engine.push_segment(helpers.segment())
                await engine.flush()
                self.assertEqual(engine.snapshot.status, "waiting_provider")
                self.assertEqual(engine.pending_count, 1)
                self.assertEqual(len(requests), 1)
                self.assertEqual(engine.snapshot.retry_after_sec, 17 if isinstance(failure, int) else 5)


class CompatibleConfigurationTests(unittest.TestCase):
    def test_external_opt_in_precedes_client_construction(self):
        with patch("app.services.live_scribe.llm.openai_compatible.httpx.AsyncClient") as client:
            with self.assertRaises(ProviderError) as caught:
                OpenAICompatibleLLM("", "", "", provider="groq", timeout_sec=7)
            self.assertEqual(caught.exception.code, "external_llm_disabled")
            client.assert_not_called()

    def test_bad_configuration_has_safe_errors_before_any_client(self):
        changes = [
            {"base_url": value} for value in (
                "", "file:///private", "https://synthetic-key@provider.invalid/v1",
                "https://provider.invalid/v1?key=synthetic-key", "https://provider.invalid/v1#synthetic-key",
            )
        ] + [{"provider": "unknown"}, {"model": ""}, {"model": "bad\nmodel"},
             {"api_key": "synthetic-key\n"}, {"api_key": ""}, {"timeout_sec": float("inf")},
             {"timeout_sec": 0}, {"response_format": "unknown"}, {"reasoning_effort": "unknown"}]
        for change in changes:
            with self.subTest(change=change), patch("app.services.live_scribe.llm.openai_compatible.httpx.AsyncClient") as client:
                options = dict(base_url="https://provider.invalid/v1", api_key="synthetic-key",
                               model="synthetic-model", provider="groq", timeout_sec=7, allow_external=True)
                options.update(change)
                with self.assertRaises(ValueError) as caught:
                    OpenAICompatibleLLM(**options)
                self.assertNotIn("synthetic-key", str(caught.exception))
                client.assert_not_called()

    def test_disabled_factory_does_not_read_fallback_settings_or_make_clients(self):
        with patch("app.services.live_scribe.factory.OpenAICompatibleLLM") as adapter:
            for values in (dict(LIVE_SCRIBE_ENABLED=False),
                           dict(LIVE_SCRIBE_ENABLED=True),
                           dict(LIVE_SCRIBE_ENABLED=True, LLM_FALLBACK_ENABLED=False)):
                self.assertIsNone(create_fallback_provider(SimpleNamespace(**values)))
            adapter.assert_not_called()

    def test_fallback_factory_reads_env_settings_and_primary_remains_gemini(self):
        for provider in ("groq", "openai"):
            settings = helpers.settings(
                SCRIBE_LLM_PROVIDER="gemini", SCRIBE_ALLOW_EXTERNAL_LLM=True,
                SCRIBE_GEMINI_API_KEY="primary-key", SCRIBE_GEMINI_MODEL="gemini-3.1-flash-lite",
                LLM_FALLBACK_ENABLED=False, LLM_FALLBACK_PROVIDER=provider,
                FALLBACK_BASE_URL="https://fallback.invalid/v1", FALLBACK_API_KEY=SecretStr("fallback-key"),
                FALLBACK_MODEL="fallback-model", FALLBACK_RESPONSE_FORMAT="json_object",
                FALLBACK_REASONING_EFFORT="none",
            )
            with self.subTest(provider=provider), patch("app.services.live_scribe.factory.OpenAICompatibleLLM") as fallback, patch(
                "app.services.live_scribe.factory.GeminiLLM"
            ) as primary:
                create_provider(settings)
                primary.assert_called_once()
                fallback.assert_not_called()
                settings.LLM_FALLBACK_ENABLED = True
                create_fallback_provider(settings)
                fallback.assert_called_once_with(
                    settings.FALLBACK_BASE_URL, "fallback-key", "fallback-model", provider=provider,
                    timeout_sec=45, allow_external=True, response_format="json_object",
                    reasoning_effort="none", client=None,
                )

    def test_application_defaults_off_and_api_key_is_secret_in_settings(self):
        required = dict(DATABASE_URL="postgresql+asyncpg://synthetic.invalid/test", SECRET_KEY="synthetic",
                        MINIO_ACCESS_KEY="synthetic", MINIO_SECRET_KEY="synthetic", LIVEKIT_API_KEY="synthetic",
                        LIVEKIT_API_SECRET="synthetic", INTERNAL_API_SECRET="synthetic",
                        TELEMEDICINE_SERVICE_TOKEN="synthetic", TELEMEDICINE_WEBHOOK_SECRET="synthetic")
        with patch.dict(os.environ, required):
            from app.core.config import Settings
        with patch.dict(os.environ, {
            "LLM_FALLBACK_ENABLED": "true", "LLM_FALLBACK_PROVIDER": "groq",
            "FALLBACK_BASE_URL": "https://api.groq.com/openai/v1", "FALLBACK_API_KEY": "fallback-secret",
            "FALLBACK_MODEL": "openai/gpt-oss-120b", "FALLBACK_REASONING_EFFORT": "low",
        }):
            settings = Settings(_env_file=None, **required)
        self.assertFalse(Settings.model_fields["LLM_FALLBACK_ENABLED"].default)
        self.assertTrue(settings.LLM_FALLBACK_ENABLED)
        self.assertEqual(settings.FALLBACK_MODEL, "openai/gpt-oss-120b")
        self.assertNotIn("fallback-secret", repr(settings))
        self.assertNotIn("fallback-secret", settings.model_dump_json())
        with self.assertRaises(ValidationError):
            Settings(_env_file=None, **required, LLM_FALLBACK_PROVIDER="invalid")
