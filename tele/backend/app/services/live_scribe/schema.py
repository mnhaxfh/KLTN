"""Strict six-field clinical state and alias-only generation contracts."""

from typing import Annotated, Literal
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


FieldName = Literal[
    "trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo",
    "huong_dieu_tri", "ket_luan",
]
FIELD_NAMES: tuple[FieldName, ...] = (
    "trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo",
    "huong_dieu_tri", "ket_luan",
)
SourceAlias = Annotated[str, Field(pattern=r"^S[1-9][0-9]*$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class TranscriptSegment(StrictModel):
    id: UUID
    speaker: Literal["doctor", "patient"]
    text: str = Field(min_length=1)
    start_ts: float = Field(allow_inf_nan=False)
    end_ts: float = Field(allow_inf_nan=False)

    @field_validator("text")
    @classmethod
    def trim_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Segment text must not be blank")
        return value


class DraftItem(StrictModel):
    text: str = Field(min_length=1)
    source_segment_ids: list[UUID] = Field(default_factory=list)
    origin: Literal["ai", "doctor_edit"] = "ai"

    @field_validator("text")
    @classmethod
    def trim_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Draft text must not be blank")
        return value

    @model_validator(mode="after")
    def require_ai_sources(self):
        if self.origin == "ai" and not self.source_segment_ids:
            raise ValueError("AI items require stored source segment IDs")
        return self


class ClinicalDraft(StrictModel):
    trieu_chung: list[DraftItem] = Field(default_factory=list)
    tien_su: list[DraftItem] = Field(default_factory=list)
    kham_lam_sang: list[DraftItem] = Field(default_factory=list)
    chan_doan_so_bo: list[DraftItem] = Field(default_factory=list)
    huong_dieu_tri: list[DraftItem] = Field(default_factory=list)
    ket_luan: list[DraftItem] = Field(default_factory=list)


class LLMItem(StrictModel):
    text: str = Field(min_length=1)
    sources: list[SourceAlias] = Field(min_length=1)
    operation: Literal["add", "replace", "remove"] = "add"
    target: str = Field(default="", pattern=r"^(I[1-9][0-9]*)?$")

    @model_validator(mode="after")
    def check_target(self):
        if (self.operation == "add") != (self.target == ""):
            raise ValueError("Add requires an empty target; replace/remove require an item ID")
        return self

    @field_validator("text")
    @classmethod
    def trim_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Item text must not be blank")
        return value


class CandidateDraft(StrictModel):
    # All six are required: omitted fields must not silently erase prior facts.
    trieu_chung: list[LLMItem]
    tien_su: list[LLMItem]
    kham_lam_sang: list[LLMItem]
    chan_doan_so_bo: list[LLMItem]
    huong_dieu_tri: list[LLMItem]
    ket_luan: list[LLMItem]


class LLMUpdate(StrictModel):
    fields: CandidateDraft
    suggested_questions: list[str] = Field(default_factory=list, max_length=3)


class WireItem(LLMItem):
    # Required on the preferred wire contract; legacy additions remain readable.
    operation: Literal["add", "replace", "remove"]
    target: str = Field(pattern=r"^(I[1-9][0-9]*)?$")


class WireUpdate(StrictModel):
    trieu_chung: list[WireItem]
    tien_su: list[WireItem]
    kham_lam_sang: list[WireItem]
    chan_doan_so_bo: list[WireItem]
    huong_dieu_tri: list[WireItem]
    ket_luan: list[WireItem]
    suggested_questions: list[str] = Field(max_length=3)


def response_schema() -> dict:
    return WireUpdate.model_json_schema()


def item_codes(state: ClinicalDraft) -> dict[str, tuple[str, int]]:
    """Request-local IDs in deterministic field/item order; never provider UUIDs."""
    entries = ((name, index) for name in FIELD_NAMES for index, _ in enumerate(getattr(state, name)))
    return {f"I{number}": entry for number, entry in enumerate(entries, 1)}


class ScribeSnapshot(StrictModel):
    draft: ClinicalDraft = Field(default_factory=ClinicalDraft)
    version: int = Field(default=0, ge=0)
    locked_fields: list[FieldName] = Field(default_factory=list)
    field_revisions: dict[FieldName, Annotated[int, Field(ge=0)]] = Field(default_factory=dict)
    suggested_questions: list[str] = Field(default_factory=list, max_length=3)
    changed_fields: list[FieldName] = Field(default_factory=list)
    status: Literal["listening", "thinking", "waiting_quota", "waiting_provider", "error"] = "listening"
    error_code: str | None = None
    retry_after_sec: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    final: bool = False
    finalize_requested: bool = False
    processed_count: int = Field(default=0, ge=0)
    pending_count: int = Field(default=0, ge=0)
    provider_active: str | None = None
    provider_status: Literal["ok", "degraded", "failover", "waiting"] = "ok"
    provider_reason: Literal["provider_overloaded", "provider_timeout", "provider_quota", "provider_error"] | None = None
    consecutive_deferrals: int = Field(default=0, ge=0)
    deferral_started_at: datetime | None = None
    deferral_elapsed_sec: float = Field(default=0.0, ge=0, allow_inf_nan=False)
    deferral_limit_reached: bool = False
    deferral_limit_reason: Literal["count", "duration"] | None = None


def field_text(state: ClinicalDraft, field: str) -> str:
    if field not in FIELD_NAMES:
        raise ValueError("Unknown clinical field")
    return "\n".join(item.text for item in getattr(state, field))


def changed_fields(before: ClinicalDraft, after: ClinicalDraft) -> list[FieldName]:
    """Compare accepted field contents; never trust model-declared changes."""
    return [field for field in FIELD_NAMES if getattr(before, field) != getattr(after, field)]
