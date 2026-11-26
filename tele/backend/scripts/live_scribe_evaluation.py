"""Evaluation-only normalized-string checklists; never used in extraction."""

from app.services.live_scribe.schema import CandidateDraft, FIELD_NAMES, item_codes
from app.services.live_scribe.grounding import evaluate_update
from app.services.live_scribe.suggestions import normalize_text


def no_op_counts(operations):
    """Exact text equality in applied operations, diagnostic only, within a batch.

    A remove/add pair must be adjacent in the same response and field. Two
    separate responses cannot form a pair. Rejected proposals are not counted.
    """
    identical_replace = sum(item["operation"] == "replace" and
                            item["before_text"] == item["after_text"] for item in operations)
    remove_add = sum(before["operation"] == "remove" and after["operation"] == "add" and
                     before["field"] == after["field"] and before["before_text"] == after["after_text"]
                     for before, after in zip(operations, operations[1:]))
    return {"identical_replace": identical_replace, "identical_remove_add_pair": remove_add,
            "total": identical_replace + remove_add}


def evaluate_checklist(draft, expected_facts):
    text = normalize_text("\n".join(item.text for name in FIELD_NAMES for item in getattr(draft, name)))
    items = []
    for kind in ("must_contain", "must_not_contain"):
        for expected in expected_facts.get(kind, []):
            normalized = normalize_text(expected)
            present = normalized in text
            items.append({"kind": kind, "text": expected, "normalized": normalized,
                          "passed": present if kind == "must_contain" else not present})
    return {
        "passed": sum(item["passed"] for item in items),
        "failed": sum(not item["passed"] for item in items),
        "total": len(items), "items": items,
        "definition": "Case/diacritic/punctuation-normalized literal substrings in final draft text, not semantic or clinical-quality judgments.",
    }


def audit_operations(candidate, aliases, previous, locked_fields=()):
    """Trace accepted operations with the unchanged core, never guessing by text.

    Prefix evaluations retain the original request's item IDs and lock policy.
    Counts become applied counts only after matching the engine's next snapshot.
    This audit uses fake data only and is never part of extraction prompts.
    """
    prefix = {name: [] for name in FIELD_NAMES}
    codes = item_codes(previous)
    operations = []
    accepted_so_far = 0
    for name in FIELD_NAMES:
        for item in getattr(candidate, name):
            prefix[name].append(item)
            result = evaluate_update(CandidateDraft(**prefix), aliases, previous, locked_fields)
            count = sum(len(items) for items in result.accepted.values())
            if count > accepted_so_far:
                target = codes.get(item.target)
                operations.append({
                    "field": name, "operation": item.operation, "target": item.target,
                    "before_text": getattr(previous, target[0])[target[1]].text if target else None,
                    "after_text": None if item.operation == "remove" else item.text,
                    "source_aliases": list(item.sources),
                })
            accepted_so_far = count
    return operations
