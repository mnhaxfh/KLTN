"""Diagnostic accounting tests; no real-provider requests in this test module."""

import json
from pathlib import Path
import unittest
from uuid import uuid4

from app.services.live_scribe.config import ScribeConfig
from app.services.live_scribe.grounding import evaluate_update, ground_update
from app.services.live_scribe.schema import CandidateDraft, ClinicalDraft, FIELD_NAMES, TranscriptSegment
from scripts.live_scribe_smoke import (
    DEFAULT_FIXTURE, MeteredProvider, SmokeRun, batches, latency_summary, load_fixture,
)
from scripts.live_scribe_diagnostics import ResponseCapture, categorical_error, diagnose
import httpx
from pydantic import ValidationError
from app.services.live_scribe.schema import LLMUpdate


def source(speaker, text):
    return TranscriptSegment(id=uuid4(), speaker=speaker, text=text, start_ts=0.0, end_ts=1.0)


class DiagnosticTests(unittest.TestCase):
    def test_diagnostic_raw_is_opt_in_and_truncated(self):
        self.assertNotIn("raw_response_excerpt", diagnose("x" * 2000))
        captured = diagnose("x" * 2000, capture_raw=True)
        self.assertEqual(len(captured["raw_response_excerpt"]), 1500)

    def test_schema_paths_and_discarded_siblings_are_counted_without_inputs(self):
        fields = {name: [] for name in FIELD_NAMES}
        fields["trieu_chung"] = [{"text": "Đau răng", "sources": ["S1"]}]
        fields["tien_su"] = "wrong type"
        raw = json.dumps({"fields": fields})
        try:
            LLMUpdate.model_validate_json(raw)
        except ValidationError as exc:
            result = diagnose(raw, exc)
        self.assertEqual(result["categories"], ["wrong_type"])
        self.assertEqual(result["pydantic_error_paths"], ["fields.tien_su"])
        self.assertEqual(len(result["valid_sibling_fields_discarded"]), 5)
        self.assertEqual(result["valid_nonempty_sibling_fields_discarded"], ["trieu_chung"])
        self.assertEqual(result["valid_items_discarded_by_response_validation"], 1)
        self.assertTrue(result["single_invalid_field"])

    def test_fixture_has_separate_question_stretch_and_valid_replay_batches(self):
        fixture, segments, indexes = load_fixture(DEFAULT_FIXTURE)
        self.assertTrue(fixture["fake_data"])
        self.assertEqual(len(segments), 36)
        chunks = list(batches(segments, indexes, 4))
        self.assertEqual([item.id for _, batch in chunks for item in batch], [item.id for item in segments])
        stretch = [batch for phase, batch in chunks if phase == "doctor_questions"]
        self.assertEqual(len(stretch), 1)
        self.assertEqual(len(stretch[0]), 6)
        self.assertTrue(all(item.speaker == "doctor" for item in stretch[0]))

    def test_guard_reasons_keep_valid_sibling_without_collateral_rejection(self):
        aliases = {
            "S1": source("patient", "Tôi đau răng"),
            "S2": source("doctor", "Bạn có sưng không?"),
            "S3": source("doctor", "Cần khám trực tiếp"),
        }
        fields = {name: [] for name in FIELD_NAMES}
        fields["trieu_chung"] = [
            {"text": "Valid sibling", "sources": ["S1"]},
            {"text": "Unknown source", "sources": ["S999"]},
        ]
        fields["tien_su"] = [{"text": "Wrong role", "sources": ["S3"]}]
        fields["kham_lam_sang"] = [{"text": "Question as fact", "sources": ["S2"]}]
        fields["huong_dieu_tri"] = [{"text": "Khám trực tiếp", "sources": ["S3"]}]
        candidate = CandidateDraft.model_validate(fields)
        evaluated = evaluate_update(candidate, aliases, ClinicalDraft())
        self.assertEqual(evaluated.draft, ground_update(candidate, aliases, ClinicalDraft()))
        self.assertEqual([item.reason for item in evaluated.rejected], [
            "unknown_alias", "wrong_speaker_role", "question_source",
        ])
        self.assertFalse(evaluated.rejected[0].collateral)
        self.assertFalse(evaluated.rejected[1].collateral)
        self.assertEqual(len(evaluated.accepted["huong_dieu_tri"]), 1)
        self.assertEqual(len(evaluated.accepted["trieu_chung"]), 1)

    def test_duplicate_proposals_are_not_counted_as_distinct_accepted_items(self):
        fields = {name: [] for name in FIELD_NAMES}
        fields["trieu_chung"] = [{"text": "Đau răng", "sources": ["S1"]}] * 2
        result = evaluate_update(CandidateDraft.model_validate(fields), {
            "S1": source("patient", "Đau răng"),
        }, ClinicalDraft())
        self.assertEqual(len(result.accepted["trieu_chung"]), 1)
        self.assertEqual(result.rejected[0].reason, "duplicate_item")

    def test_latency_uses_nearest_rank_p95_and_no_invented_empty_sample(self):
        self.assertEqual(latency_summary([]), {"samples": 0, "median_ms": None, "p95_ms": None})
        self.assertEqual(latency_summary(list(range(1, 21))), {"samples": 20, "median_ms": 10.5, "p95_ms": 19})


class FakeInner:
    model = "fake-diagnostics"
    limiter_key = "fake:diagnostics"

    def __init__(self, raw):
        self.raw = raw

    async def complete_json(self, system, user, schema):
        return self.raw


class ProviderAccountingTests(unittest.IsolatedAsyncioTestCase):
    async def test_http_error_capture_records_only_status_and_allowlisted_category(self):
        capture = ResponseCapture()
        await capture.response(httpx.Response(403, headers={"secret-header": "SYNTHETIC_SECRET_HEADER"}, json={"error": {
            "status": "PERMISSION_DENIED", "code": 403, "message": "SYNTHETIC_SECRET_ERROR_BODY",
            "details": [{"reason": "SERVICE_DISABLED", "metadata": {"key": "SYNTHETIC_KEY"}}],
        }}))
        self.assertEqual(capture.http_error, {"http_status": 403, "error": {
            "status": "PERMISSION_DENIED", "code": 403, "details": [{"reason": "SERVICE_DISABLED"}],
        }})
        self.assertEqual(capture.raw, "")
        self.assertNotIn("SYNTHETIC_SECRET_ERROR_BODY", str(vars(capture)))

    async def test_message_is_never_inspected_to_infer_a_category(self):
        capture = ResponseCapture()
        await capture.response(httpx.Response(400, json={"error": {"message": "API key not valid: SYNTHETIC_KEY"}}))
        self.assertEqual(capture.http_error, {"http_status": 400, "error": {}})
        self.assertNotIn("SYNTHETIC_KEY", str(vars(capture)))

    async def test_unrecognized_error_values_are_not_retained_as_categorical_data(self):
        result = categorical_error({"error": {"status": "SYNTHETIC_KEY", "code": True,
                                               "details": [{"reason": "SYNTHETIC_KEY"}, None]}})
        self.assertEqual(result, {"status": "UNRECOGNIZED", "details": [{"reason": "UNRECOGNIZED"}]})
        self.assertEqual(categorical_error(["not an envelope"]), {})

    async def test_success_text_capture_remains_opt_in(self):
        capture = ResponseCapture()
        await capture.response(httpx.Response(200, json={"message": {"content": "SYNTHETIC_RAW_TEXT"}}))
        self.assertEqual(capture.raw, "")

    async def test_schema_failure_has_unknown_item_count_without_fake_denominator(self):
        provider = MeteredProvider(FakeInner("not-json"), ScribeConfig())
        prompt = json.dumps({"mode": "incremental", "segments": []})
        returned = await provider.complete_json("unchanged", prompt, {})
        self.assertEqual(returned, "not-json")
        record = provider.attempts[0]
        self.assertTrue(record.schema_error)
        self.assertTrue(record.schema_item_count_unknown)
        self.assertEqual(record.schema_rejected_item_count, 0)

    async def test_retry_suffix_and_schema_valid_accounting_do_not_modify_response(self):
        fields = {name: [] for name in FIELD_NAMES}
        fields["trieu_chung"] = [{"text": "Đau răng", "sources": ["S1"]}]
        raw = json.dumps({"fields": fields, "suggested_questions": []})
        provider = MeteredProvider(FakeInner(raw), ScribeConfig())
        prompt = json.dumps({"mode": "incremental", "segments": [
            {"alias": "S1", "speaker": "patient", "text": "Tôi đau răng"},
        ]}) + "\nRepair the previous invalid response."
        self.assertEqual(await provider.complete_json("unchanged", prompt, {}), raw)
        self.assertEqual(provider.attempts[0].accepted_counts["trieu_chung"], 1)
        self.assertEqual(provider.attempts[0].status, "valid_response")

    async def test_extra_envelope_key_salvages_item_then_runs_source_guard(self):
        fields = {name: [] for name in FIELD_NAMES}
        fields["trieu_chung"] = [{"text": "Đau răng", "sources": ["S1"]}]
        raw = json.dumps({"fields": fields, "unexpected": True})
        provider = MeteredProvider(FakeInner(raw), ScribeConfig())
        await provider.complete_json("unchanged", json.dumps({"mode": "incremental", "segments": []}), {})
        record = provider.attempts[0]
        self.assertEqual(record.schema_rejected_item_count, 0)
        self.assertFalse(record.schema_item_count_unknown)
        self.assertEqual(record.status, "usable_partial")
        self.assertEqual(record.rejected["unknown_alias"][0]["field"], "trieu_chung")
