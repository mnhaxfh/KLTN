import unicodedata
import unittest

from asr_scoring import align, normalize_asr, score_asr, wer_tokens
from reference_core import normalize_asr as base_normalize


def occurrence(text, surface, category="procedure", start=0, canonical=None):
    pos = text.index(surface,start)
    return {"surface":surface,"text_start":pos,"text_end":pos+len(surface),
            "category":category,"canonical_term":canonical or surface.lower()}


def pair(ref, hyp, terms=(), case="demo", role="doctor"):
    return {"case_id":case,"role":role,"reference":ref,"hypothesis":hyp,"terms":list(terms)}


class FdiTests(unittest.TestCase):
    def test_coordinate_both_numbers_after_rang(self):
        self.assertEqual(wer_tokens("Răng 12 và 22"),wer_tokens("Răng một hai và hai hai"))
        self.assertEqual(wer_tokens("răng số mười hai và hai mươi hai"),wer_tokens("răng 12 và 22"))

    def test_coordinate_both_numbers_after_anatomical_anchor(self):
        reference = "mầm răng vĩnh viễn 12 và 22"
        self.assertEqual(normalize_asr(reference),normalize_asr("Mầm răng vĩnh viễn một hai và hai hai"))
        self.assertEqual(normalize_asr(reference),normalize_asr("mầm răng vĩnh viễn 12 và hai hai"))

    def test_list_of_three_and_explicit_repeated_anchor(self):
        self.assertEqual(normalize_asr("răng một hai, hai hai và ba sáu"),"răng 12 22 và 36")
        self.assertEqual(normalize_asr("răng số một hai và răng hai hai"),"răng 12 và răng 22")

    def test_numbers_left_right_repeats_and_order_are_distinct(self):
        reference = "răng 12 và 22"
        for hyp in ("răng 12 và 23","răng 22 và 12","răng 12 và 12","răng 12","răng một hai và hai ba"):
            with self.subTest(hyp=hyp):
                self.assertNotEqual(wer_tokens(reference),wer_tokens(hyp))
        self.assertNotEqual(wer_tokens("răng số ba mươi sáu"),wer_tokens("răng ba năm"))

    def test_does_not_normalize_ordinary_cardinals_or_units(self):
        for text in ("cháu mười hai tuổi","uống hai hai mg","hai hai mm","sau một hai ngày",
                     "răng một hai ngày vẫn đau","răng hai ba đến hai bốn ngày","răng số mười hai tuổi",
                     "đau răng một hai phẩy năm mm","điều trị tủy cả hai ba ngày",
                     "hai hai độ","hai hai giây","răng hai chín","răng 12,22 mm"):
            with self.subTest(text=text):
                self.assertEqual(normalize_asr(text),text)
        self.assertEqual(normalize_asr("răng 12mm"),"răng 12 mm")
        self.assertNotEqual(normalize_asr("12 mg"),normalize_asr("22 mg"))

    def test_preserves_ambiguous_duration_with_nam(self):
        self.assertEqual(normalize_asr("Mất răng hai năm trước"),"mất răng hai năm trước")
        self.assertEqual(normalize_asr("răng số hai năm"),"răng 25")
        self.assertEqual(normalize_asr("răng hai năm và hai sáu"),"răng 25 và 26")

    def test_preserves_non_fdi_base_rules(self):
        pairs = ["Đau! [cười] Ờ, không đau.", "Thuốc 500mg/kg. Nhiệt độ 38°C.",
                 "Dùng 1/3 liều, -1,5 mm.", "Chụp CBCT. Ừm.", "Vùng bên trái."]
        for text in pairs:
            self.assertEqual(normalize_asr(text),base_normalize(text))
            self.assertEqual(normalize_asr(unicodedata.normalize("NFD",text)),base_normalize(text))
        self.assertNotEqual(normalize_asr("dã đau"),normalize_asr("đã đau"))


class AsrMetricTests(unittest.TestCase):
    def test_micro_wer_and_cer_sum_over_pairs(self):
        result = score_asr([pair("a","",case="empty_hyp"),pair("a b c","a d c e",case="large"),
                            pair("","x",case="empty_ref")])
        for metric in ("micro_wer","micro_cer"):
            self.assertEqual(result[metric],{"substitutions":1,"deletions":1,"insertions":2,
                                              "reference_units":4,"errors":4,"rate":1.0})

    def test_cer_is_codepoint_without_spaces(self):
        result = score_asr([pair("đã đau","đã dau")])
        self.assertEqual(result["micro_cer"]["reference_units"],5)
        self.assertEqual(result["micro_cer"]["errors"],1)
        self.assertEqual(result["micro_wer"]["rate"],0.5)

    def test_zero_denominator_and_insertions(self):
        result = score_asr([pair("","a")])
        self.assertIsNone(result["micro_wer"]["rate"])
        self.assertEqual(result["micro_wer"]["insertions"],1)
        self.assertIsNone(result["dental_term_accuracy"]["accuracy"])

    def test_repeated_term_requires_two_distinct_occurrences(self):
        text = "viêm tủy và viêm tủy"
        terms = [occurrence(text,"viêm tủy","pathology"),occurrence(text,"viêm tủy","pathology",start=4)]
        result = score_asr([pair(text,"viêm tủy",terms)])
        self.assertEqual(result["dental_term_accuracy"]["accuracy"],0.5)
        self.assertEqual(sum(r["correct"] for r in result["occurrence_results"]),1)

    def test_multiword_term_must_match_contiguously(self):
        text = "cạo láng gốc răng"
        result = score_asr([pair(text,"cạo láng lại gốc răng",[occurrence(text,text)])])
        self.assertEqual(result["dental_term_accuracy"]["correct"],0)

    def test_fdi_report_counts_only_correct_ordered_occurrences(self):
        text = "mầm răng vĩnh viễn 12 và 22"
        terms = [occurrence(text,code,"fdi") for code in ("12","22")]
        terms.append(occurrence(text,"mầm răng","anatomy"))
        self.assertEqual(score_asr([pair(text,"mầm răng vĩnh viễn một hai và hai hai",terms)])["fdi_accuracy"]["accuracy"],1)
        result = score_asr([pair(text,"mầm răng vĩnh viễn một hai và hai ba",terms)])
        self.assertEqual(result["fdi_accuracy"],{"correct":1,"reference_occurrences":2,"accuracy":0.5})
        self.assertEqual(result["dental_term_accuracy"]["accuracy"],2/3)
        self.assertEqual(result["dental_lexical_term_accuracy"]["accuracy"],1)

    def test_fdi_term_can_be_annotated_in_reviewed_spoken_reference(self):
        text = "răng một hai và hai hai"
        terms = [occurrence(text,"một hai","fdi",canonical="12"),occurrence(text,"hai hai","fdi",canonical="22")]
        self.assertEqual(score_asr([pair(text,"răng 12 và 22",terms)])["fdi_accuracy"]["correct"],2)

    def test_overlapping_reference_terms_refused(self):
        text = "viêm tủy"
        with self.assertRaisesRegex(ValueError,"Overlapping"):
            score_asr([pair(text,text,[occurrence(text,text),occurrence(text,"tủy")])])

    def test_no_cross_track_alignment(self):
        rows = [pair("viêm tủy","",role="doctor"),pair("","viêm tủy",role="patient")]
        result = score_asr(rows)
        self.assertEqual(result["micro_wer"]["errors"],4)
        self.assertEqual(align(["a","a"],["a"]).counts["M"],1)