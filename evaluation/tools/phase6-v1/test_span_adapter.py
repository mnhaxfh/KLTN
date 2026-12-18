"""Regression checks for the release-only FDI span adapter."""

import argparse
from pathlib import Path
import unittest
from score_asr_release import load_scorer


def annotation(text,surface,code):
    start=text.index(surface)
    return {"surface":surface,"text_start":start,"text_end":start+len(surface),
            "category":"fdi","canonical_term":code}


class SpanChecks(unittest.TestCase):
    def test_first_code_keeps_coordinated_context(self):
        text="Hai răng ba năm và ba sáu bên trái."
        term=annotation(text,"ba năm","35")
        tokens=self.scorer.wer_tokens(text)
        a,b=self.scorer._token_span(text,tokens,term)
        self.assertEqual(tokens[a:b],["35"])
        self.assertEqual(self.scorer.wer_tokens(text),self.scorer.wer_tokens("Hai răng 35 và 36 bên trái."))

    def test_isolated_ambiguous_code_stays_literal_and_is_scored(self):
        text="Đã nhổ răng ba năm trông đang lành."
        one=annotation(text,"ba năm","35")
        row={"case_id":"fixture","role":"doctor","reference":text,"hypothesis":text,"terms":[one]}
        self.assertEqual(self.scorer.wer_tokens(text)[3:5],["ba","năm"])
        self.assertEqual(self.scorer.score_asr([row])["fdi_accuracy"]["correct"],1)
        row["hypothesis"]="Đã nhổ răng hai năm trông đang lành."
        self.assertEqual(self.scorer.score_asr([row])["fdi_accuracy"]["correct"],0)

    def test_ambiguous_spelling_does_not_change_duration(self):
        text="Mất răng hai năm trước."
        self.assertEqual(self.scorer.normalize_asr(text),"mất răng hai năm trước")

    def test_mismatched_code_and_partial_span_rejected(self):
        text="Đã nhổ răng ba năm."
        with self.assertRaises(ValueError):
            self.scorer._token_span(text,self.scorer.wer_tokens(text),annotation(text,"ba năm","25"))
        with self.assertRaises(ValueError):
            self.scorer._token_span(text,self.scorer.wer_tokens(text),annotation(text,"a năm","35"))


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dataset",type=Path,required=True)
    args=p.parse_args()
    SpanChecks.scorer=load_scorer(args.dataset)
    unittest.main(argv=[__file__])