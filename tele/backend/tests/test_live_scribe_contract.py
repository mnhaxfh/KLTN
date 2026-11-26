"""Offline contract salvage, explicit corrections, locks and evaluation isolation."""

import json
import unittest
from uuid import uuid4

from app.services.live_scribe.grounding import evaluate_update, make_aliases
from app.services.live_scribe.prompts import build_user_prompt
from app.services.live_scribe.schema import (
    CandidateDraft, ClinicalDraft, DraftItem, FIELD_NAMES, LLMItem, TranscriptSegment, response_schema,
)
from app.services.live_scribe.validation import parse_update
from scripts.live_scribe_evaluation import evaluate_checklist
from scripts.live_scribe_smoke import DEFAULT_FIXTURE, SECOND_FIXTURE, load_fixture
from tests.test_live_scribe_core import FakeLLM, segment
from tests import test_live_scribe_core as engine_tests


def candidate(name, *items):
    return CandidateDraft(**{field: list(items) if field == name else [] for field in FIELD_NAMES})


class ContractTests(unittest.TestCase):
    def test_one_wrong_field_does_not_discard_valid_sibling(self):
        fields = {field: [] for field in FIELD_NAMES}
        fields["trieu_chung"] = [{"text": "Đau", "sources": ["S1"]}]
        fields["tien_su"] = "invalid"
        result = parse_update(json.dumps({"fields": fields}))
        self.assertEqual(result.update.fields.trieu_chung[0].text, "Đau")
        self.assertEqual(result.update.fields.tien_su, [])
        self.assertEqual(result.issues, [{"type": "list_type", "loc": ("fields", "tien_su")}])

    def test_one_invalid_item_does_not_discard_valid_sibling(self):
        result = parse_update(json.dumps({"trieu_chung": [
            {"text": "Đau", "sources": ["S1"]},
            {"text": "Not accepted", "sources": ["not-an-alias"]},
            {"text": 42, "sources": ["S1"]},
        ]}))
        self.assertEqual(len(result.update.fields.trieu_chung), 1)
        self.assertEqual(len(result.rejected_items), 2)

    def test_malformed_response_remains_failure_and_invalid_values_are_never_coerced(self):
        for raw in ("not json", "[]", "null", '{"fields": []}', '{"trieu_chung": [1]}'):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                parse_update(raw)

    def test_empty_lists_and_missing_fields_never_delete_previous_facts(self):
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Đau", source_segment_ids=[uuid4()])])
        result = evaluate_update(parse_update(json.dumps({"trieu_chung": []})).update.fields, {}, previous)
        self.assertEqual(result.draft, previous)

    def test_explicit_correction_replaces_only_target_and_updates_evidence(self):
        old, new = segment("Đau bên phải"), segment("Tôi nói nhầm, bên trái")
        previous = ClinicalDraft(trieu_chung=[
            DraftItem(text="Đau bên phải", source_segment_ids=[old.id]),
            DraftItem(text="Đau hai ngày", source_segment_ids=[old.id]),
        ])
        result = evaluate_update(candidate("trieu_chung", LLMItem(
            text="Đau bên trái", sources=["S2"], operation="replace", target="I1",
        )), make_aliases([old, new]), previous)
        self.assertEqual([item.text for item in result.draft.trieu_chung], ["Đau bên trái", "Đau hai ngày"])
        self.assertEqual(result.draft.trieu_chung[0].source_segment_ids, [new.id])
        self.assertEqual(previous.trieu_chung[0].text, "Đau bên phải")

    def test_negation_replaces_earlier_positive_symptom(self):
        old, new = segment("Có sốt"), segment("Tôi đính chính, không sốt")
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Sốt", source_segment_ids=[old.id])])
        result = evaluate_update(candidate("trieu_chung", LLMItem(
            text="Không sốt", sources=["S2"], operation="replace", target="I1",
        )), make_aliases([old, new]), previous)
        self.assertEqual([item.text for item in result.draft.trieu_chung], ["Không sốt"])

    def test_removal_rejected_on_locked_field(self):
        source = segment("Không sốt")
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Sốt", source_segment_ids=[uuid4()])])
        result = evaluate_update(candidate("trieu_chung", LLMItem(
            text="Rút thông tin sốt", sources=["S1"], operation="remove", target="I1",
        )), make_aliases([source]), previous, ["trieu_chung"])
        self.assertEqual(result.draft, previous)
        self.assertEqual(result.rejected[0].reason, "locked_field")

    def test_removal_citing_doctor_question_rejected(self):
        old = segment("Quan sát thấy sưng", "doctor")
        question = segment("Có sưng không?", "doctor")
        previous = ClinicalDraft(kham_lam_sang=[DraftItem(text="Sưng", source_segment_ids=[old.id])])
        result = evaluate_update(candidate("kham_lam_sang", LLMItem(
            text="Rút thông tin sưng", sources=["S2"], operation="remove", target="I1",
        )), make_aliases([old, question]), previous)
        self.assertEqual(result.draft, previous)
        self.assertEqual(result.rejected[0].reason, "question_source")

    def test_target_must_exist_in_same_field_and_cannot_be_used_twice(self):
        source = segment("Không sốt")
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Sốt", source_segment_ids=[uuid4()])])
        removal = LLMItem(text="Rút sốt", sources=["S1"], operation="remove", target="I1")
        aliases = make_aliases([source])
        for name, items in (("tien_su", [removal]), ("trieu_chung", [removal, removal])):
            result = evaluate_update(candidate(name, *items), aliases, previous)
            self.assertEqual(result.rejected[0].reason, "unknown_item")
        self.assertEqual(result.draft.trieu_chung, [])

    def test_short_item_codes_are_in_prompt_but_evaluation_metadata_is_not(self):
        for path in (DEFAULT_FIXTURE, SECOND_FIXTURE):
            fixture, segments, _ = load_fixture(path)
            draft = ClinicalDraft(trieu_chung=[DraftItem(text="Đau", source_segment_ids=[segments[1].id])])
            text = build_user_prompt(draft, make_aliases(segments))
            self.assertEqual(json.loads(text)["current_draft"]["trieu_chung"][0]["id"], "I1")
            self.assertNotIn("expected_facts", text)
            self.assertNotIn("must_not_contain", text)
            self.assertGreater(evaluate_checklist(draft, fixture["expected_facts"])["total"], 0)
        self.assertIn("trieu_chung", response_schema()["required"])
        self.assertNotIn("fields", response_schema()["properties"])


class EngineContractTests(unittest.IsolatedAsyncioTestCase):
    engine = engine_tests.ScribeEngineTests.engine
    async def test_partial_output_is_applied_without_spending_a_retry(self):
        raw = json.dumps({"fields": {"trieu_chung": [
            {"text": "Đau", "sources": ["S1"]}, {"text": 42, "sources": ["S1"]},
        ], "tien_su": "bad"}})
        llm = FakeLLM(raw)
        engine = self.engine(llm)
        await engine.push_segment(segment())
        await engine.flush()
        self.assertEqual(engine.state.trieu_chung[0].text, "Đau")
        self.assertEqual(len(llm.calls), 1)
        self.assertEqual(engine.pending_count, 0)
