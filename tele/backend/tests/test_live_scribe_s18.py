"""Offline harness recovery/usage diagnostics with synthetic HTTP responses only."""

import argparse
import asyncio
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

import httpx

from app.services.live_scribe.config import ScribeConfig
from app.services.live_scribe.rate_limiter import ProcessRateLimiter
from app.services.live_scribe.schema import ScribeSnapshot
from scripts.live_scribe_diagnostics import ResponseCapture, usage_counts
from scripts.live_scribe_evaluation import no_op_counts
from scripts.live_scribe_smoke import (
    Attempt, DEFAULT_FIXTURE, MeteredLimiter, MeteredProvider, SmokeRun,
    compare, parse_args, run, token_summary,
)
from tests import test_live_scribe_core as helpers


class RecoveryTests(unittest.IsolatedAsyncioTestCase):
    async def replay(self, failures=(), *, tolerance=0, config_changes=None, **options):
        """Exercise the unchanged adapter+engine against a fake HTTP provider."""
        config = ScribeConfig(**dict(provider="gemini", allow_external_llm=True, min_interval_sec=0,
                              debounce_sec=0.001, rpm_budget=100, request_timeout_sec=1,
                              backoff_base_sec=0.005, backoff_max_sec=0.01,
                              backoff_jitter_ratio=0) | (config_changes or {}))
        settings = helpers.settings(**{
            "SCRIBE_" + {"provider": "LLM_PROVIDER", "rpm_budget": "LLM_RPM_BUDGET"}.get(name, name.upper()): value
            for name, value in config.model_dump().items()
        }, SCRIBE_GEMINI_API_KEY="synthetic-offline-key", SCRIBE_GEMINI_MODEL="synthetic-offline-model")
        pending = list(failures)
        requests, clients = [], []

        async def respond(request):
            requests.append(request)
            outcome = pending.pop(0) if pending else None
            if outcome == "timeout":
                raise httpx.ReadTimeout("synthetic", request=request)
            if outcome == "engine_timeout":
                await asyncio.sleep(10)
            if outcome == "cancelled":
                raise asyncio.CancelledError
            if outcome == "blocked":
                await asyncio.sleep(10)
            if type(outcome) is int:
                return httpx.Response(outcome, json={"error": {"code": outcome, "status": "UNAVAILABLE",
                    "message": "SYNTHETIC_ERROR_TEXT_MUST_NOT_BE_RETAINED"}})
            body = {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": helpers.response()}]}}]}
            if isinstance(outcome, dict):
                body["usageMetadata"] = outcome
            return httpx.Response(200, json=body)

        client_type = httpx.AsyncClient

        def client_factory(**kwargs):
            client = client_type(transport=httpx.MockTransport(respond), **kwargs)
            clients.append(client)
            return client

        args = argparse.Namespace(**(dict(env_file=Path("unused"), fixture=DEFAULT_FIXTURE, batch_size=4,
            max_runtime_sec=None, max_run_minutes=0.1, tolerate_failures=tolerance,
            capture_raw=False, output=None) | options))
        with patch("scripts.live_scribe_smoke.httpx.AsyncClient", side_effect=client_factory), patch(
            "scripts.live_scribe_smoke.get_process_limiter", return_value=ProcessRateLimiter(100)
        ), redirect_stdout(StringIO()):
            summary = await run(args, configured=(config, settings))
        self.assertTrue(all(client.is_closed for client in clients))
        self.assertEqual(config.request_timeout_sec, 1)
        return summary, requests

    async def test_503_twice_then_success_uses_engine_timers_and_completes(self):
        summary, requests = await self.replay([503, 503], tolerance=2)
        self.assertTrue(summary["completed"])
        self.assertIsNone(summary["run_error"])
        self.assertEqual(summary["transient_failure_counts"], {"503": 2, "timeout": 0, "other": 0})
        self.assertEqual(summary["http_attempts"], len(requests))
        self.assertEqual(summary["provider_cooldown_events"], 2)
        self.assertGreater(summary["backoff_wait_seconds"], 0)
        self.assertTrue(summary["doctor_question_stretch"]["isolated"])
        self.assertEqual(summary["doctor_question_stretch"]["provider_attempts"], 0)

    async def test_transport_timeout_then_success_uses_single_ordinary_retry(self):
        summary, _ = await self.replay(["timeout"], tolerance=1)
        self.assertTrue(summary["completed"])
        self.assertEqual(summary["transient_failure_counts"]["timeout"], 1)
        self.assertEqual(summary["provider_cooldown_events"], 0)

    async def test_engine_timeout_override_is_local_and_cancelled_attempt_is_counted(self):
        summary, requests = await self.replay(["engine_timeout"], tolerance=1, request_timeout_sec=0.02)
        self.assertTrue(summary["completed"])
        self.assertEqual(summary["transient_failure_counts"]["timeout"], 1)
        self.assertEqual(summary["request_timeout_sec"], 0.02)
        self.assertEqual(summary["config"]["request_timeout_sec"], 0.02)
        self.assertEqual(requests[0].extensions["timeout"]["read"], 0.02)
        self.assertEqual(ScribeConfig().request_timeout_sec, 45)

    async def test_exceeding_tolerance_stops_without_an_extra_http_attempt(self):
        summary, requests = await self.replay([503, 503, 503], tolerance=2)
        self.assertFalse(summary["completed"])
        self.assertFalse(summary["final"])
        self.assertEqual(summary["run_error"], "transient_failure_limit_exceeded")
        self.assertEqual(summary["http_attempts"], 3)
        self.assertEqual(len(requests), 3)
        self.assertEqual(summary["transient_failures"], 3)
        self.assertEqual(summary["status"], "waiting_provider")
        self.assertGreater(summary["pending_count"], 0)

    async def test_default_zero_stops_on_first_503(self):
        summary, requests = await self.replay([503])
        self.assertEqual(summary["run_error"], "first_request_failure_stop")
        self.assertEqual(len(requests), 1)
        self.assertFalse(summary["completed"])

    async def test_first_429_still_stops_even_with_large_tolerance(self):
        summary, requests = await self.replay([429], tolerance=100)
        self.assertFalse(summary["completed"])
        self.assertEqual(len(requests), 1)
        self.assertEqual(summary["http_429_count"], 1)
        self.assertEqual(summary["transient_failures"], 0)
        self.assertEqual(summary["run_error"], "external_quota_exhausted_skip")

    async def test_core_ordinary_retry_cap_is_not_extended_by_tolerance(self):
        summary, requests = await self.replay(["timeout", "timeout", "timeout"], tolerance=10)
        self.assertFalse(summary["completed"])
        self.assertEqual(summary["run_error"], "core_retry_exhausted")
        self.assertEqual(summary["transient_failure_counts"]["timeout"], 2)
        self.assertEqual(len(requests), 2)

    async def test_exceeding_timeout_budget_blocks_the_core_immediate_retry(self):
        summary, requests = await self.replay(["timeout", "timeout"], tolerance=0)
        self.assertFalse(summary["completed"])
        self.assertEqual(summary["run_error"], "first_request_failure_stop")
        self.assertEqual(summary["transient_failure_counts"]["timeout"], 1)
        self.assertEqual(len(requests), 1)

    async def test_existing_core_deferral_ceiling_marks_incomplete_without_resume(self):
        summary, requests = await self.replay([503, 503], tolerance=10,
                                              config_changes={"max_consecutive_deferrals": 2})
        self.assertFalse(summary["completed"])
        self.assertEqual(summary["run_error"], "core_deferral_limit_reached")
        self.assertEqual(summary["status"], "waiting_provider")
        self.assertEqual(len(requests), 2)

    async def test_deadline_in_backoff_stops_with_wait_time_and_no_extra_request(self):
        summary, requests = await self.replay([503], tolerance=5, max_run_minutes=0.0005,
            config_changes={"backoff_base_sec": 10, "backoff_max_sec": 10})
        self.assertFalse(summary["completed"])
        self.assertEqual(summary["run_error"], "run_deadline_exceeded")
        self.assertEqual(summary["transient_failure_counts"]["503"], 1)
        self.assertGreater(summary["backoff_wait_seconds"], 0)
        self.assertEqual(len(requests), 1)

    async def test_bare_cancellation_does_not_cause_a_harness_retry(self):
        summary, requests = await self.replay(["cancelled"], tolerance=1)
        self.assertFalse(summary["completed"])
        self.assertEqual(summary["run_error"], "core_cancelled_no_retry")
        self.assertEqual(summary["transient_failure_counts"]["other"], 1)
        self.assertEqual(len(requests), 1)

    async def test_wall_clock_deadline_marks_incomplete_without_counting_cleanup_cancellation(self):
        summary, requests = await self.replay(["blocked"], tolerance=5, **{"max_run_minutes": 0.0005})
        self.assertFalse(summary["completed"])
        self.assertEqual(summary["run_error"], "run_deadline_exceeded")
        self.assertEqual(summary["transient_failures"], 0)
        self.assertEqual(len(requests), 1)

    async def test_other_transient_http_codes_are_separate_from_503(self):
        summary, _ = await self.replay([500, 502, 504], tolerance=3)
        self.assertTrue(summary["completed"])
        self.assertEqual(summary["transient_failure_counts"], {"503": 0, "timeout": 0, "other": 3})

    async def test_usage_is_recorded_per_attempt_counts_only_and_thinking_config_unchanged(self):
        summary, requests = await self.replay([
            {"promptTokenCount": 100, "candidatesTokenCount": 12, "thoughtsTokenCount": 3,
             "totalTokenCount": 115, "text": "SYNTHETIC_SECRET", "thoughtSignature": "SYNTHETIC_SECRET"},
            {"candidatesTokenCount": 20, "thoughtsTokenCount": 0},
        ])
        self.assertTrue(summary["completed"])
        self.assertEqual(summary["output_tokens"], {"samples": 2, "median_tokens": 16.0, "p95_tokens": 20})
        self.assertEqual(summary["thinking_tokens"], {"samples": 2, "median_tokens": 1.5, "p95_tokens": 3})
        self.assertNotIn("SYNTHETIC_SECRET", json.dumps(summary))
        for request in requests:
            self.assertNotIn("thinkingConfig", json.loads(request.content)["generationConfig"])

    async def test_fatal_http_failure_is_not_tolerated(self):
        summary, requests = await self.replay([403], tolerance=10)
        self.assertFalse(summary["completed"])
        self.assertEqual(len(requests), 1)
        self.assertEqual(summary["transient_failures"], 0)
        self.assertNotIn("SYNTHETIC_ERROR_TEXT", json.dumps(summary))


class AccountingTests(unittest.IsolatedAsyncioTestCase):
    async def test_usage_capture_never_retains_text_and_resets_missing_metadata(self):
        capture = ResponseCapture()
        provider = MeteredProvider(helpers.FakeLLM(), ScribeConfig(), capture=capture)

        async def reply(system, user, schema):
            await capture.response(httpx.Response(200, json={
                "usageMetadata": {"promptTokenCount": 5, "candidatesTokenCount": 0,
                    "thoughtsTokenCount": 2, "totalTokenCount": 7, "text": "PRIVATE_USAGE_TEXT"},
                "candidates": [{"content": {"parts": [{"text": "PRIVATE_RESPONSE_TEXT", "thought": True}]}}],
            }))
            return helpers.response()

        provider.inner.complete_json = reply
        await provider.complete_json("unused", '{"mode":"incremental","segments":[]}', {})
        self.assertEqual(provider.attempts[0].usage_counts,
                         {"promptTokenCount": 5, "candidatesTokenCount": 0, "thoughtsTokenCount": 2, "totalTokenCount": 7})
        self.assertNotIn("PRIVATE_", str(vars(capture)))
        self.assertNotIn("PRIVATE_", str(vars(provider.attempts[0])))
        await capture.response(httpx.Response(200, json={"message": {"content": "PRIVATE_RESPONSE_TEXT"}}))
        self.assertEqual(capture.usage, {})
        await capture.response(httpx.Response(503, json={"error": {"message": "PRIVATE_ERROR_TEXT"},
                                                       "usageMetadata": {"totalTokenCount": 8, "text": "PRIVATE_TEXT"}}))
        self.assertEqual(capture.usage, {"totalTokenCount": 8})
        self.assertNotIn("PRIVATE_", str(vars(capture)))

    async def test_waiting_is_measured_once_and_excluded_from_latency_statistics(self):
        clock = helpers.Clock()
        provider = MeteredProvider(helpers.FakeLLM(), ScribeConfig())
        provider.attempts = [Attempt(1, "incremental", status="valid_response", latency_ms=15)]
        observer = SmokeRun(provider, MeteredLimiter(ProcessRateLimiter(100)), clock=clock)
        observer.batch_latencies = [15]
        with redirect_stdout(StringIO()):
            await observer.on_update(ScribeSnapshot(status="waiting_provider", retry_after_sec=10))
            clock.advance(4)
            await observer.on_update(ScribeSnapshot(status="waiting_provider", retry_after_sec=6))
            clock.advance(6)
            await observer.on_update(ScribeSnapshot(status="thinking"))
        summary = observer.summarize(ScribeSnapshot(), stretch=None, error="synthetic", metadata={})
        self.assertEqual(summary["backoff_wait_seconds"], 10)
        self.assertEqual(summary["provider_attempt_latency"]["median_ms"], 15)
        self.assertEqual(summary["completed_batch_latency"]["median_ms"], 15)

    async def test_comparison_tolerance_budget_is_reset_per_fixture(self):
        config = ScribeConfig(provider="gemini", allow_external_llm=True)
        settings = helpers.settings(SCRIBE_GEMINI_API_KEY="synthetic-key", SCRIBE_GEMINI_MODEL="synthetic-model")
        with tempfile.TemporaryDirectory() as folder:
            args = argparse.Namespace(provider="gemini", env_file=Path("unused"), output_dir=Path(folder), tolerate_failures=1)
            with patch("scripts.live_scribe_smoke.load_settings", return_value=(config, settings)), patch(
                "scripts.live_scribe_smoke.run", new_callable=AsyncMock, side_effect=[
                    {"http_429_count": 0, "final": False, "run_error": "transient_failure_limit_exceeded"},
                    {"http_429_count": 0, "final": True, "run_error": None},
                ],
            ) as replay:
                self.assertEqual(await compare(args), 1)
            self.assertEqual(replay.await_count, 2)

    async def test_batch_no_ops_count_only_applied_operations_without_cross_response_pairs(self):
        provider = MeteredProvider(helpers.FakeLLM(), ScribeConfig())
        remove = {"field": "trieu_chung", "operation": "remove", "before_text": "Đau", "after_text": None}
        add = {"field": "trieu_chung", "operation": "add", "before_text": None, "after_text": "Đau"}
        replace = {"field": "trieu_chung", "operation": "replace", "before_text": "Đau", "after_text": "Đau"}
        provider.attempts = [
            Attempt(1, "incremental", batch="1:conversation", applied_operations=[replace, remove, add]),
            Attempt(2, "incremental", batch="2:conversation", applied_operations=[remove]),
            Attempt(3, "incremental", batch="2:conversation", applied_operations=[add]),
            Attempt(4, "incremental", batch="3:conversation", accepted_operations=[replace]),
        ]
        observer = SmokeRun(provider, MeteredLimiter(ProcessRateLimiter(100)))
        observer.batch_names = ["1:conversation", "2:conversation", "3:conversation", "4:doctor_questions"]
        summary = observer.summarize(ScribeSnapshot(), stretch=None, error=None, metadata={})
        self.assertEqual([item["total"] for item in summary["no_op_operations_by_batch"]], [2, 0, 0, 0])
        self.assertEqual(summary["no_op_operation_count"], 2)


class PureDiagnosticTests(unittest.TestCase):
    def test_usage_allowlist_rejects_text_bool_negative_float_and_unknown_keys(self):
        self.assertEqual(usage_counts({"usageMetadata": {"promptTokenCount": True, "candidatesTokenCount": "12",
            "thoughtsTokenCount": -1, "totalTokenCount": 2.5, "text": "PRIVATE_TEXT"}}), {})
        self.assertEqual(usage_counts(None), {})
        self.assertEqual(usage_counts({"usageMetadata": "PRIVATE_TEXT"}), {})
        self.assertEqual(token_summary([Attempt(1, "incremental")], "thoughtsTokenCount")["samples"], 0)

    def test_no_op_counts_are_exact_adjacent_same_field_and_per_response(self):
        def operation(kind, before, after, field="trieu_chung"):
            return {"operation": kind, "before_text": before, "after_text": after, "field": field}
        same = operation("replace", "Đau", "Đau")
        remove = operation("remove", "Đau", None)
        add = operation("add", None, "Đau")
        self.assertEqual(no_op_counts([same, remove, add]),
                         {"identical_replace": 1, "identical_remove_add_pair": 1, "total": 2})
        self.assertEqual(no_op_counts([operation("replace", "Đau", "đau")])["total"], 0)
        self.assertEqual(no_op_counts([remove])["total"], 0)
        self.assertEqual(no_op_counts([add])["total"], 0)
        self.assertEqual(no_op_counts([remove, {**add, "field": "tien_su"}])["total"], 0)
        self.assertEqual(no_op_counts([remove, same, add])["total"], 1)

    def test_cli_defaults_and_validation(self):
        args = parse_args([])
        self.assertEqual(args.tolerate_failures, 0)
        self.assertEqual(args.max_run_minutes, 25)
        self.assertIsNone(args.request_timeout_sec)
        with redirect_stderr(StringIO()):
            for options in (["--tolerate-failures", "-1"], ["--request-timeout-sec", "nan"],
                            ["--request-timeout-sec", "0"], ["--max-run-minutes", "inf"],
                            ["--max-run-minutes", "0"], ["--max-runtime-sec", "-1"]):
                with self.subTest(options=options), self.assertRaises(SystemExit):
                    parse_args(options)
