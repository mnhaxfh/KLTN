"""Map per-generation aliases to stored evidence and enforce source-role policy."""

from collections.abc import Sequence
from dataclasses import dataclass, field as dataclass_field

from .schema import CandidateDraft, ClinicalDraft, DraftItem, FIELD_NAMES, TranscriptSegment, item_codes
from .suggestions import is_doctor_question


_PATIENT_FIELDS = frozenset({"trieu_chung", "tien_su"})


@dataclass(frozen=True)
class GuardRejection:
    field: str
    text: str
    sources: tuple[str, ...]
    reason: str
    collateral: bool = False


@dataclass
class GroundingEvaluation:
    draft: ClinicalDraft
    accepted: dict[str, list[DraftItem]] = dataclass_field(default_factory=dict)
    rejected: list[GuardRejection] = dataclass_field(default_factory=list)


def make_aliases(segments: Sequence[TranscriptSegment]) -> dict[str, TranscriptSegment]:
    """Assign short stable aliases within one generation without exposing UUIDs."""
    unique: dict = {}
    for segment in segments:
        prior = unique.get(segment.id)
        if prior is not None and prior != segment:
            raise ValueError("Conflicting source segment ID")
        unique.setdefault(segment.id, segment.model_copy(deep=True))
    return {f"S{index}": segment for index, segment in enumerate(unique.values(), start=1)}


def ground_update(
    candidate: CandidateDraft,
    aliases: dict[str, TranscriptSegment],
    previous: ClinicalDraft,
    locked_fields: Sequence[str] = (),
) -> ClinicalDraft:
    """Apply independently validated, source-backed operations to unlocked fields.

    Provenance is an eligibility guard, not proof of semantic entailment.
    Conclusion is deliberately doctor-assertion-only, like diagnosis and plan,
    so it cannot introduce a patient fact solely from a doctor's question.
    """
    return evaluate_update(candidate, aliases, previous, locked_fields).draft


def evaluate_update(
    candidate: CandidateDraft,
    aliases: dict[str, TranscriptSegment],
    previous: ClinicalDraft,
    locked_fields: Sequence[str] = (),
) -> GroundingEvaluation:
    """Expose the same guard decisions for standalone fake-data diagnostics.

    Counts refer to proposed items in this response, not unique clinical facts.
    Invalid items do not discard valid siblings. Accepted counts are operations,
    including removals; removed rationale text is never stored in the draft.
    """
    blocked_context = not aliases or all(
        segment.speaker == "doctor" and is_doctor_question(segment.text)
        for segment in aliases.values()
    )
    result = previous.model_copy(deep=True)
    evaluation = GroundingEvaluation(result, {name: [] for name in FIELD_NAMES})
    codes = item_codes(previous)
    consumed = set()
    for field in FIELD_NAMES:
        eligible_speaker = "patient" if field in _PATIENT_FIELDS else "doctor"
        for item in getattr(candidate, field):
            segments = [aliases.get(alias) for alias in item.sources]
            if any(segment is None for segment in segments):
                reason = "unknown_alias"
            elif any(segment.speaker != eligible_speaker for segment in segments):
                reason = "wrong_speaker_role"
            elif eligible_speaker == "doctor" and any(is_doctor_question(segment.text) for segment in segments):
                reason = "question_source"
            else:
                reason = None
            if reason is None and blocked_context:
                reason = "question_source" if aliases else "unknown_alias"
            if reason is None and field in locked_fields:
                reason = "locked_field"
            target = codes.get(item.target)
            if reason is None and item.operation != "add" and (
                target is None or target[0] != field or item.target in consumed
            ):
                reason = "unknown_item"
            if reason:
                evaluation.rejected.append(GuardRejection(
                    field, item.text, tuple(item.sources), reason,
                ))
                continue
            segments = [aliases[alias] for alias in item.sources]
            source_ids = list(dict.fromkeys(segment.id for segment in segments))
            fact = DraftItem(text=item.text, source_segment_ids=source_ids)
            values = getattr(result, field)
            if item.operation == "add" and fact in values:
                evaluation.rejected.append(GuardRejection(
                    field, item.text, tuple(item.sources), "duplicate_item",
                ))
                continue
            if item.operation == "add":
                values.append(fact)
            else:
                original = getattr(previous, field)[target[1]]
                index = values.index(original)
                consumed.add(item.target)
                if item.operation == "remove":
                    values.pop(index)
                else:
                    values[index] = fact
            evaluation.accepted[field].append(fact)
    return evaluation
