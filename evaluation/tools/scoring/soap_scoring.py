"""Deterministic SOAP scoring from saved, human-adjudicated matching decisions."""

from collections import Counter
from pathlib import Path

from reference_core import FIELDS, read_json, read_jsonl, sha
from asr_scoring import ratio

GROUP_OF = dict(zip(FIELDS, ("S","S","O","A","P","K"), strict=True))
FINAL_REVIEWS = {"human_confirmed","adjudicated"}
STATUSES = {"matched","distorted","unsupported","supported_unlabeled","duplicate"}
CONTRACT = {"eligible","outside_contract","unknown"}
TAG_BY_STATUS = {"duplicate":"duplicate","unsupported":"no_evidence","supported_unlabeled":"coverage_gap"}
ERRORS = {"wrong_field","wrong_subject","wrong_tooth","wrong_anatomy","wrong_time","wrong_polarity",
          "wrong_certainty","wrong_event_status","lost_condition","wrong_speaker","other_distortion",
          "no_evidence","outside_contract","coverage_gap","duplicate"}


def load_reference(manifest_path, require_frozen=True):
    """Use the manifest's case membership and checked fact flags as denominators."""
    manifest_path = Path(manifest_path)
    doc = read_json(manifest_path)
    if require_frozen and doc["status"] != "frozen":
        raise ValueError("Official scoring requires a frozen reference manifest")
    root = manifest_path.resolve().parent
    reference = {}
    for case in doc["cases"]:
        key = case["case_id"]
        if key in reference:
            raise ValueError(f"Repeated manifest case: {key}")
        base = (root / case["reference_path"]).resolve()
        facts_path = base / "clinical_facts.jsonl"
        turns_path = base / "transcript.jsonl"
        for path in (facts_path, turns_path):
            if sha(path) != doc["files_sha256"][path.relative_to(root).as_posix()]:
                raise ValueError(f"Reference checksum mismatch: {path.name} ({key})")
        facts = read_jsonl(facts_path)
        turns = read_jsonl(turns_path)
        if any(row["conversation_id"] != key for row in [*facts,*turns]):
            raise ValueError("Reference manifest and rows disagree on case ID")
        reference[key] = {"facts":facts,"utterance_ids":[t["utterance_id"] for t in turns]}
    if not reference or doc.get("case_count",len(reference)) != len(reference):
        raise ValueError("Invalid reference case inventory")
    return reference, sha(manifest_path)


def _ref_index(reference):
    rows, active = {}, {}
    for case_id, case in reference.items():
        turn_ids = case["utterance_ids"]
        if len(set(turn_ids)) != len(turn_ids):
            raise ValueError("Repeated reference utterance ID")
        for row in case["facts"]:
            key = (case_id, row["fact_id"])
            if key in rows or row["field"] not in FIELDS or row["status"] not in {"active","superseded"}:
                raise ValueError("Duplicate or malformed reference fact")
            if (type(row["required_final"]) is not bool or type(row["role_eligible_tele"]) is not bool
                    or row["required_final"] and (row["status"] != "active" or not row["role_eligible_tele"])):
                raise ValueError("Invalid required_final or role flags")
            ids = row["source_utterance_ids"]
            if not ids or not set(ids) <= set(turn_ids):
                raise ValueError("Invalid reference evidence")
            rows[key] = row
            if row["status"] == "active":
                active[key] = row
    return rows, active


def _inventory(reference, run_cases, decisions):
    expected = set()
    seen_cases = set()
    for item in run_cases:
        case_id, ids = item["case_id"], item["output_unit_ids"]
        if case_id in seen_cases or len(ids) != len(set(ids)) or any(not id_.strip() for id_ in ids):
            raise ValueError("Repeated case or output unit in run inventory")
        seen_cases.add(case_id)
        expected.update((case_id, uid) for uid in ids)
    if seen_cases != reference.keys():
        raise ValueError("Run inventory must cover every manifest case, including empty drafts")
    by_id = {(row["case_id"],row["output_unit_id"]):row for row in decisions}
    if len(decisions) != len(by_id) or by_id.keys() != expected:
        raise ValueError("Decision table and output inventory differ")
    return by_id


def _decision_matches(reference, all_facts, active, by_id):
    linked = {}
    for (case_id, uid), row in by_id.items():
        status = row["status"]
        fid = row["reference_fact_id"]
        ref_key = (case_id, fid)
        field = row["predicted_field"]
        evidence = row["evidence_utterance_ids"]
        duplicate_of = row["duplicate_of"]
        errors = set(row["error_types"])
        if row["review_status"] not in FINAL_REVIEWS:
            raise ValueError("Every decision needs human review before scoring")
        if (status not in STATUSES or row["contract_status"] not in CONTRACT or not errors <= ERRORS
                or field not in FIELDS or not row["predicted_text"].strip() or not row["reason"].strip()):
            raise ValueError(f"Invalid row {case_id}/{uid}")
        if len(evidence) != len(set(evidence)) or not set(evidence) <= set(reference[case_id]["utterance_ids"]):
            raise ValueError("Unknown or repeated evidence utterance")
        if status in TAG_BY_STATUS and TAG_BY_STATUS[status] not in errors:
            raise ValueError(f"Missing error tag for {status}")
        if fid is not None and ref_key not in all_facts:
            raise ValueError("Unknown reference fact")
        if status in {"matched","distorted","supported_unlabeled"} and not evidence:
            raise ValueError(f"Evidence required for {status}")
        if (status == "duplicate") != (duplicate_of is not None):
            raise ValueError("Only duplicates link to another output unit")
        if status == "duplicate":
            winner = by_id.get((case_id,duplicate_of))
            if winner is None or winner["status"] == "duplicate" or (fid is not None and fid != winner["reference_fact_id"]):
                raise ValueError("Invalid duplicate link")
        elif status == "matched":
            if ref_key not in active or ref_key in linked:
                raise ValueError("Matches must be one-to-one and use active references")
            fact = active[ref_key]
            if not set(evidence) & set(fact["source_utterance_ids"]):
                raise ValueError("Matched row must cite at least one evidence turn of the reference fact")
            if not fact["role_eligible_tele"] and row["contract_status"] != "outside_contract":
                raise ValueError("Outside-role matches must retain the contract flag")
            if (field != fact["field"]) != ("wrong_field" in errors):
                raise ValueError("Field mismatch must be logged explicitly")
            linked[ref_key] = row
        elif status in {"unsupported","supported_unlabeled"} and fid is not None:
            raise ValueError("These statuses have no reference fact")
    return linked


def _metrics(tp, predicted, references):
    return {"tp":tp,"fp":predicted-tp,"fn":references-tp,"predicted":predicted,
            "reference_facts":references,"precision":ratio(tp,predicted),"recall":ratio(tp,references),
            "f1":ratio(2*tp,predicted+references)}


def score_soap(reference, run_cases, decisions):
    """Summarize strict reference metrics and report semantic error classes separately."""
    all_facts, active = _ref_index(reference)
    decisions = list(decisions)
    by_id = _inventory(reference, run_cases, decisions)
    linked = _decision_matches(reference, all_facts, active, by_id)
    predictions = [r for r in decisions if r["status"] != "duplicate"]
    statuses = Counter(r["status"] for r in predictions)
    contracts = Counter(r["contract_status"] for r in predictions)
    supports_by_status = Counter(r["status"] for r in predictions if r["contract_status"]=="outside_contract")
    field_correct = sum(row["predicted_field"]==active[key]["field"] for key,row in linked.items())
    fact_groups = {
        "required": lambda r: r["required_final"],
        "supplemental_eligible": lambda r: not r["required_final"] and r["role_eligible_tele"],
        "supplemental_outside_role": lambda r: not r["role_eligible_tele"],
        "tele_eligible": lambda r: r["role_eligible_tele"],
    }
    recall = {}
    for group, qualifies in fact_groups.items():
        keys = {k for k,r in active.items() if qualifies(r)}
        count = len(keys & linked.keys())
        recall[group] = {"matched":count,"reference_facts":len(keys),"recall":ratio(count,len(keys))}
    group_metrics = {}
    for g in ("S","O","A","P","K"):
        g_predicted = sum(GROUP_OF[r["predicted_field"]]==g for r in predictions)
        g_reference = sum(GROUP_OF[r["field"]]==g for r in active.values())
        g_tp = sum(GROUP_OF[r["predicted_field"]]==GROUP_OF[active[k]["field"]]==g for k,r in linked.items())
        group_metrics[g] = _metrics(g_tp,g_predicted,g_reference)
    return {
        "content_micro":_metrics(len(linked),len(predictions),len(active)),
        "recall_groups":recall,"group_micro":group_metrics,
        "field_accuracy":{"correct":field_correct,"matched":len(linked),"accuracy":ratio(field_correct,len(linked))},
        "unsupported":{"count":statuses["unsupported"],"rate":ratio(statuses["unsupported"],len(predictions))},
        "output_status_counts":{name:statuses[name] for name in sorted(STATUSES-{"duplicate"})},
        "contract_status_counts":{name:contracts[name] for name in sorted(CONTRACT)},
        "outside_contract_by_semantic_status":dict(sorted(supports_by_status.items())),
        "duplicates_excluded":len(decisions)-len(predictions),
        "superseded_excluded":len(all_facts)-len(active),
        "guard_flagged_active":sum(bool(r.get("guard_flags_at_whole_turn")) for r in active.values()),
    }