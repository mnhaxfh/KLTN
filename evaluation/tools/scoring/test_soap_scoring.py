import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from reference_core import sha
from soap_scoring import load_reference, score_soap

S,O,A,P,K = "trieu_chung","kham_lam_sang","chan_doan_so_bo","huong_dieu_tri","ket_luan"


def fact(fid, field, required=True, eligible=True, active=True, flagged=False):
    return {"fact_id":fid,"field":field,"status":"active" if active else "superseded",
            "required_final":required,"role_eligible_tele":eligible,"source_utterance_ids":["u1"],
            "guard_flags_at_whole_turn":["u1"] if flagged else []}


def decision(uid, field, status, fid=None, dup=None, errors=(), contract="eligible", case="dev-example"):
    return {"case_id":case,"output_unit_id":uid,"predicted_field":field,"predicted_text":"Ví dụ",
            "status":status,"reference_fact_id":fid,"duplicate_of":dup,"contract_status":contract,
            "evidence_utterance_ids":[] if status in {"unsupported","duplicate"} else ["u1"],
            "error_types":list(errors),"reason":"Đã đối chiếu với lượt nguồn","review_status":"human_confirmed"}


class SoapTests(unittest.TestCase):
    def setUp(self):
        self.reference = {"dev-example":{"utterance_ids":["u1"],"facts":[
            fact("f1",S),fact("f2",O,flagged=True),fact("f3",A),fact("f4",P,required=False),
            fact("f5",P,required=False,eligible=False),fact("old",S,required=False,active=False),
        ]},"empty":{"utterance_ids":["u2"],"facts":[]}}
        self.decisions = [
            decision("out1",S,"matched","f1"),
            decision("out2",K,"duplicate","f1",dup="out1",errors=["duplicate"]),
            decision("out3",A,"matched","f2",errors=["wrong_field"]),
            decision("out4",A,"distorted","f3",errors=["wrong_certainty"]),
            decision("out5",P,"matched","f5",errors=["outside_contract"],contract="outside_contract"),
            decision("out6",K,"supported_unlabeled",errors=["coverage_gap"]),
            decision("out7",P,"unsupported",errors=["no_evidence"],contract="unknown"),
        ]
        self.inventory = [{"case_id":"dev-example","output_unit_ids":[r["output_unit_id"] for r in self.decisions]},
                          {"case_id":"empty","output_unit_ids":[]}]

    def test_all_active_content_and_hallucination_are_separate(self):
        result = score_soap(self.reference,self.inventory,self.decisions)
        self.assertEqual(result["content_micro"],{"tp":3,"fp":3,"fn":2,"predicted":6,"reference_facts":5,
                                                  "precision":0.5,"recall":0.6,"f1":6/11})
        self.assertEqual(result["unsupported"],{"count":1,"rate":1/6})
        self.assertEqual(result["output_status_counts"]["supported_unlabeled"],1)
        self.assertEqual(result["output_status_counts"]["distorted"],1)
        self.assertEqual(result["outside_contract_by_semantic_status"],{"matched":1})
        self.assertEqual(result["duplicates_excluded"],1)
        self.assertEqual(result["superseded_excluded"],1)
        self.assertEqual(result["guard_flagged_active"],1)

    def test_required_eligible_and_distinct_supplemental_recall(self):
        r = score_soap(self.reference,self.inventory,self.decisions)["recall_groups"]
        self.assertEqual(r["required"],{"matched":2,"reference_facts":3,"recall":2/3})
        self.assertEqual(r["tele_eligible"],{"matched":2,"reference_facts":4,"recall":0.5})
        self.assertEqual(r["supplemental_eligible"]["recall"],0)
        self.assertEqual(r["supplemental_outside_role"]["recall"],1)

    def test_field_accuracy_and_group_mismatch(self):
        result = score_soap(self.reference,self.inventory,self.decisions)
        self.assertEqual(result["field_accuracy"],{"correct":2,"matched":3,"accuracy":2/3})
        self.assertEqual([result["group_micro"][g]["reference_facts"] for g in "SOAPK"],[1,1,1,2,0])
        self.assertEqual(result["group_micro"]["O"]["fn"],1)
        self.assertEqual(result["group_micro"]["A"]["fp"],2)
        self.assertIsNone(result["group_micro"]["K"]["recall"])

    def test_a_unique_conclusion_match_counts_for_content(self):
        rows = deepcopy(self.decisions)
        rows[0].update(predicted_field=K,error_types=["wrong_field"])
        rows[1]["predicted_field"] = S
        result = score_soap(self.reference,self.inventory,rows)
        self.assertEqual(result["content_micro"]["tp"],3)
        self.assertEqual(result["field_accuracy"]["correct"],1)

    def test_reject_many_to_one_match(self):
        rows = deepcopy(self.decisions)
        rows[1].update(status="matched",predicted_field=S,duplicate_of=None,
                       evidence_utterance_ids=["u1"],error_types=[])
        with self.assertRaisesRegex(ValueError,"one-to-one"):
            score_soap(self.reference,self.inventory,rows)

    def test_superseded_cannot_be_matched_but_can_be_cited(self):
        rows = deepcopy(self.decisions)
        rows[3]["reference_fact_id"] = "old"
        score_soap(self.reference,self.inventory,rows)
        rows[0]["reference_fact_id"] = "old"
        with self.assertRaisesRegex(ValueError,"active"):
            score_soap(self.reference,self.inventory,rows)

    def test_unknown_evidence_and_unreviewed_decisions_refused(self):
        for changes in ({"evidence_utterance_ids":["other"]},{"review_status":"proposed"}):
            with self.subTest(changes=changes):
                rows = deepcopy(self.decisions)
                rows[0].update(changes)
                with self.assertRaises(ValueError):
                    score_soap(self.reference,self.inventory,rows)

    def test_run_and_decisions_must_include_cases_with_empty_drafts(self):
        with self.assertRaisesRegex(ValueError,"every manifest case"):
            score_soap(self.reference,self.inventory[:1],self.decisions)
        with self.assertRaisesRegex(ValueError,"inventory differ"):
            score_soap(self.reference,self.inventory,self.decisions[:-1])

    def test_zero_denominators(self):
        ref = {"empty":{"utterance_ids":["u2"],"facts":[]}}
        result = score_soap(ref,[{"case_id":"empty","output_unit_ids":[]}],[])
        self.assertIsNone(result["content_micro"]["f1"])
        self.assertIsNone(result["unsupported"]["rate"])

    def test_manifest_checks_frozen_release_hashes_and_counts(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            case = root/"demo"
            case.mkdir()
            facts = case/"clinical_facts.jsonl"
            turns = case/"transcript.jsonl"
            facts.write_text(json.dumps(dict(fact("f1",S),conversation_id="demo"))+"\n")
            turns.write_text(json.dumps({"conversation_id":"demo","utterance_id":"u1"})+"\n")
            mf = root/"manifest.json"
            doc = {"status":"frozen","case_count":1,"cases":[{"case_id":"demo","reference_path":"demo"}],
                   "files_sha256":{"demo/clinical_facts.jsonl":sha(facts),"demo/transcript.jsonl":sha(turns)}}
            mf.write_text(json.dumps(doc))
            reference,digest = load_reference(mf)
            self.assertEqual(digest,sha(mf))
            metric = score_soap(reference,[{"case_id":"demo","output_unit_ids":[]}],[])
            self.assertEqual(metric["content_micro"]["reference_facts"],1)
            facts.write_text("")
            with self.assertRaisesRegex(ValueError,"checksum"):
                load_reference(mf)
            doc["status"] = "draft"
            mf.write_text(json.dumps(doc))
            with self.assertRaisesRegex(ValueError,"frozen"):
                load_reference(mf)