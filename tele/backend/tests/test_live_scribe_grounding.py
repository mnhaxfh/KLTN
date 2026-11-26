"""Offline provenance, alias contracts and dental suggestion safeguards."""

import json
import unittest
from uuid import uuid4

from pydantic import ValidationError

from app.services.live_scribe.grounding import ground_update, make_aliases
from app.services.live_scribe.prompts import SYSTEM_PROMPT, build_user_prompt
from app.services.live_scribe.schema import (
    CandidateDraft, ClinicalDraft, DraftItem, FIELD_NAMES, LLMItem, LLMUpdate,
    ScribeSnapshot, TranscriptSegment, changed_fields,
)
from app.services.live_scribe.suggestions import (
    filter_suggestions, is_doctor_question, is_low_value_batch, normalize_text,
)


def segment(text, speaker="patient", *, source_id=None):
    return TranscriptSegment(
        id=source_id or uuid4(), speaker=speaker, text=text, start_ts=0.0, end_ts=1.0,
    )


def candidate(**fields):
    return CandidateDraft(**{field: fields.get(field, []) for field in FIELD_NAMES})


class LiveScribeSchemaTests(unittest.TestCase):
    def test_six_empty_fields_have_independent_defaults(self):
        first, second = ClinicalDraft(), ClinicalDraft()
        self.assertEqual(tuple(ClinicalDraft.model_fields), FIELD_NAMES)
        first.trieu_chung.append(DraftItem(text="Đau răng", source_segment_ids=[uuid4()]))
        self.assertEqual(second.trieu_chung, [])

    def test_candidate_requires_every_field_and_rejects_extra_fields(self):
        with self.assertRaises(ValidationError):
            CandidateDraft()
        payload = candidate().model_dump()
        with self.assertRaises(ValidationError):
            CandidateDraft(**payload, unknown=[])
        with self.assertRaises(ValidationError):
            CandidateDraft(**{**payload, "trieu_chung": None})

    def test_llm_alias_contract_has_no_uuid_or_quote_field(self):
        for sources in ([], [str(uuid4())], ["S0"], ["s1"], ["S1 injected"]):
            with self.subTest(sources=sources), self.assertRaises(ValidationError):
                LLMItem(text="Đau răng", sources=sources)
        with self.assertRaises(ValidationError):
            LLMItem(text="Đau răng", sources=["S1"], quote="ĐAU RĂNG")
        self.assertNotIn("uuid", json.dumps(LLMUpdate.model_json_schema()).lower())

    def test_ai_sources_required_and_manual_origin_is_distinct(self):
        with self.assertRaises(ValidationError):
            DraftItem(text="Đau răng")
        item = DraftItem(text="Bác sĩ sửa", origin="doctor_edit")
        self.assertEqual(item.source_segment_ids, [])

    def test_blank_text_unknown_speaker_and_nonfinite_timestamp_rejected(self):
        for value in ("", "   "):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                segment(value)
        with self.assertRaises(ValidationError):
            segment("Nội dung", "outsider")
        with self.assertRaises(ValidationError):
            TranscriptSegment(id=uuid4(), speaker="patient", text="Đau", start_ts=float("nan"), end_ts=1.0)

    def test_snapshot_validates_field_whitelist_and_safe_status(self):
        self.assertEqual(ScribeSnapshot().version, 0)
        for values in ({"changed_fields": ["unknown"]}, {"locked_fields": ["unknown"]},
                       {"field_revisions": {"trieu_chung": -1}}, {"status": "complete"}):
            with self.subTest(values=values), self.assertRaises(ValidationError):
                ScribeSnapshot(**values)


class LiveScribeGroundingTests(unittest.TestCase):
    def test_aliases_map_saved_ids_without_exposing_ids_to_model(self):
        patient = segment("RĂNG HÀM DƯỚI BÊN TRÁI ĐAU HAI NGÀY")
        doctor = segment("Tôi đề nghị khám trực tiếp", "doctor")
        aliases = make_aliases([patient, doctor, patient])
        self.assertEqual(list(aliases), ["S1", "S2"])
        result = ground_update(candidate(
            trieu_chung=[LLMItem(text="Đau răng hàm dưới trái hai ngày", sources=["S1"])],
            huong_dieu_tri=[LLMItem(text="Khám trực tiếp", sources=["S2"])],
        ), aliases, ClinicalDraft())
        self.assertEqual(result.trieu_chung[0].source_segment_ids, [patient.id])
        self.assertEqual(result.huong_dieu_tri[0].source_segment_ids, [doctor.id])
        self.assertEqual(result.trieu_chung[0].origin, "ai")

    def test_conflicting_source_id_cannot_reassign_evidence(self):
        patient = segment("Đau răng")
        forged = segment("Không đau răng", source_id=patient.id)
        with self.assertRaises(ValueError):
            make_aliases([patient, forged])

    def test_patient_fields_reject_doctor_sources_and_preserve_previous(self):
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Đau răng", source_segment_ids=[uuid4()])])
        sources = make_aliases([segment("Tôi ghi nhận đau răng", "doctor")])
        result = ground_update(candidate(
            trieu_chung=[LLMItem(text="Sưng lợi", sources=["S1"])],
            tien_su=[LLMItem(text="Dị ứng thuốc", sources=["S1"])],
        ), sources, previous)
        self.assertEqual(result.trieu_chung, previous.trieu_chung)
        self.assertEqual(result.tien_su, [])

    def test_doctor_fields_and_conclusion_reject_patient_sources(self):
        sources = make_aliases([segment("Tôi nghĩ là sâu răng")])
        proposed = {
            field: [LLMItem(text="Nhận định không được bác sĩ xác nhận", sources=["S1"])]
            for field in ("kham_lam_sang", "chan_doan_so_bo", "huong_dieu_tri", "ket_luan")
        }
        result = ground_update(candidate(**proposed), sources, ClinicalDraft())
        self.assertEqual(result, ClinicalDraft())

    def test_unknown_or_mixed_role_alias_preserves_previous_and_valid_sibling(self):
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Đau răng", source_segment_ids=[uuid4()])])
        sources = make_aliases([segment("Không sốt"), segment("Quan sát không thấy sưng", "doctor")])
        for aliases in (["S999"], ["S1", "S2"]):
            with self.subTest(aliases=aliases):
                result = ground_update(candidate(
                    trieu_chung=[LLMItem(text="Không sốt", sources=["S1"]),
                                 LLMItem(text="Dữ kiện sai nguồn", sources=aliases)],
                ), sources, previous)
                self.assertEqual(result.trieu_chung[:-1], previous.trieu_chung)
                self.assertEqual(result.trieu_chung[-1].text, "Không sốt")

    def test_doctor_question_only_sequence_does_not_change_draft(self):
        questions = [
            "Anh có sốt không?", "ANH DA UONG THUOC CHUA", "DAU RANG NAO",
            "SUNG BAO LAU", "ANH CO DI UNG THUOC KHONG",
        ]
        previous = ClinicalDraft()
        history = []
        for question in questions:
            history.append(segment(question, "doctor"))
            malicious = candidate(**{
                field: [LLMItem(text="Thông tin bịa từ câu hỏi", sources=["S1"])]
                for field in FIELD_NAMES
            })
            previous = ground_update(malicious, make_aliases(history), previous)
            self.assertEqual(previous, ClinicalDraft())

    def test_question_cannot_fill_doctor_field_in_mixed_transcript(self):
        aliases = make_aliases([segment("Không sốt"), segment("ANH CO SUNG KHONG", "doctor")])
        result = ground_update(candidate(
            kham_lam_sang=[LLMItem(text="Sưng lợi", sources=["S2"])],
            ket_luan=[LLMItem(text="Bệnh nhân sưng lợi", sources=["S2"])],
        ), aliases, ClinicalDraft())
        self.assertEqual(result.kham_lam_sang, [])
        self.assertEqual(result.ket_luan, [])

    def test_no_quote_matching_rejects_uppercase_unaccented_stt(self):
        aliases = make_aliases([segment("TOI KHONG SOT VA DA UONG MOT VIEN THUOC TOI QUA")])
        result = ground_update(candidate(
            tien_su=[LLMItem(text="Không sốt; đã uống một viên thuốc tối qua", sources=["S1"])],
        ), aliases, ClinicalDraft())
        self.assertEqual(len(result.tien_su), 1)

    def test_valid_clear_correction_and_code_computed_changes(self):
        sources = make_aliases([segment("Tôi đính chính là không sốt")])
        previous = ClinicalDraft(trieu_chung=[DraftItem(text="Sốt", source_segment_ids=[uuid4()])])
        result = ground_update(candidate(
            trieu_chung=[LLMItem(text="Bệnh nhân đính chính không sốt", sources=["S1"], operation="remove", target="I1")],
            tien_su=[LLMItem(text="Bệnh nhân đính chính không sốt", sources=["S1"])],
        ), sources, previous)
        self.assertEqual(result.trieu_chung, [])
        self.assertEqual(changed_fields(previous, result), ["trieu_chung", "tien_su"])
        self.assertEqual(len(previous.trieu_chung), 1)

    def test_prompt_current_state_and_schema_never_serialize_source_uuid(self):
        patient = segment("Đau răng")
        draft = ClinicalDraft(trieu_chung=[DraftItem(text="Đau răng", source_segment_ids=[patient.id])])
        text = build_user_prompt(draft, make_aliases([patient]), ["trieu_chung"], True)
        self.assertNotIn(str(patient.id), text)
        payload = json.loads(text)
        self.assertEqual(payload["current_draft"]["trieu_chung"][0]["sources"], ["S1"])
        self.assertEqual(payload["segments"][0]["alias"], "S1")
        self.assertEqual(payload["mode"], "finalize")
        self.assertIn("tooth", SYSTEM_PROMPT)
        self.assertNotIn("source_segment_ids", text)


class LiveScribeSuggestionTests(unittest.TestCase):
    def test_normalization_handles_uppercase_accents_and_punctuation(self):
        self.assertEqual(normalize_text("ĐAU RĂNG, KHÔNG SỐT!"), "dau rang khong sot")
        self.assertEqual(normalize_text("Đau_răng"), "dau rang")

    def test_unpunctuated_questions_and_declarative_negation(self):
        for question in ("ANH DA UONG THUOC CHUA", "DAU RANG NAO", "ANH CO SUNG KHONG", "SUNG BAO LAU",
                         "DAU MUC DO MAY", "ANH THAY SUNG O VI TRI NAO", "ANH DAU KHI NHAI HA"):
            with self.subTest(question=question):
                self.assertTrue(is_doctor_question(question))
        for assertion in ("Không sốt", "Tôi quan sát không thấy sưng", "Chẩn đoán sơ bộ là viêm lợi"):
            with self.subTest(assertion=assertion):
                self.assertFalse(is_doctor_question(assertion))

    def test_filler_skip_keeps_short_meaningful_replies(self):
        self.assertTrue(is_low_value_batch([segment("Alo"), segment("Cảm ơn")]))
        for text in ("36", "8/10", "Có", "Không", "Dạ", "Vâng ạ", "Dạ ạ"):
            with self.subTest(text=text):
                self.assertFalse(is_low_value_batch([segment(text)]))

    def test_suggestions_deduplicate_across_case_accents_and_rounds(self):
        recent = [segment("ANH DA DUNG THUOC GI", "doctor")]
        self.assertEqual(filter_suggestions([
            "Anh đã dùng thuốc gì?", "Anh có dị ứng thuốc không?",
            "ANH CO DI UNG THUOC KHONG", "Đau răng bao lâu?", "Anh có sưng lợi không?",
        ], recent, ["Đau răng bao lâu?"]), ["Anh có dị ứng thuốc không?", "Anh có sưng lợi không?"])

    def test_generic_shared_word_keeps_different_dental_questions(self):
        self.assertEqual(filter_suggestions(
            ["Anh có đau khi nhai không?"], [segment("Anh có đau khi lạnh không?", "doctor")],
        ), ["Anh có đau khi nhai không?"])

    def test_suggestions_are_capped_without_mutating_input(self):
        questions = ["Đau ở răng nào?", "Đã sưng bao lâu?", "Đang dùng thuốc gì?", "Có dị ứng thuốc không?"]
        self.assertEqual(len(filter_suggestions(questions, [])), 3)
        self.assertEqual(len(questions), 4)


if __name__ == "__main__":
    unittest.main()
