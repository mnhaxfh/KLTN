"""Strict item validation with independent field/item salvage, without text repair."""

from dataclasses import dataclass
import json

from pydantic import TypeAdapter, ValidationError

from .schema import CandidateDraft, FIELD_NAMES, LLMItem, LLMUpdate, WireUpdate


@dataclass
class ParsedUpdate:
    update: LLMUpdate
    issues: list[dict]
    rejected_items: list[dict]
    valid_fields: list[str]


def parse_update(raw: str) -> ParsedUpdate:
    """Missing/invalid data cannot clear old facts; only sourced operations can.

    The known legacy envelope is supported. Arbitrary envelopes, wrong types,
    unknown keys and invalid items never become clinical facts. Issues contain
    types/paths only, without Pydantic input values or transcript text.
    """
    body = json.loads(raw)
    legacy = isinstance(body, dict) and "fields" in body
    contract = LLMUpdate if legacy else WireUpdate
    try:
        contract.model_validate(body)
    except ValidationError as exc:
        issues = [{"type": error["type"], "loc": error["loc"]}
                  for error in exc.errors(include_input=False, include_url=False)]
    else:
        issues = []
    fields = body.get("fields") if legacy else body
    if not isinstance(fields, dict):
        raise ValueError("No usable clinical fields")
    accepted, valid_fields, rejected = {}, [], []
    for name in FIELD_NAMES:
        values = fields.get(name)
        accepted[name] = []
        if not isinstance(values, list):
            continue
        valid_fields.append(name)
        for index, value in enumerate(values):
            try:
                item = LLMItem.model_validate(value)
            except ValidationError:
                rejected.append({"field": name, "index": index})
            else:
                accepted[name].append(item)
    # A malformed nonempty list alone is not useful. Empty validated lists are
    # valid no-ops, preserving the existing contract's empty-response behavior.
    usable = any(not fields[name] or accepted[name] for name in valid_fields)
    if not usable:
        raise ValueError("No usable clinical fields")
    questions = []
    values = body.get("suggested_questions", [])
    if isinstance(values, list):
        for value in values[:3]:
            try:
                questions.append(TypeAdapter(str).validate_python(value, strict=True))
            except ValidationError:
                pass
    return ParsedUpdate(LLMUpdate(fields=CandidateDraft(**accepted), suggested_questions=questions),
                        issues, rejected, valid_fields)
