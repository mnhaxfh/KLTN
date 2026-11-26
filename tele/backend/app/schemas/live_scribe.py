"""Doctor-only draft transport; never included in patient/clinical-save schemas."""

from datetime import datetime
from typing import Annotated, Literal, Union
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.services.live_scribe.schema import FieldName, ScribeSnapshot

RoomName = Annotated[str, Field(min_length=1, max_length=255)]


class Capability(BaseModel):
    enabled: bool


class RoomRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    room_name: RoomName


class EditRequest(RoomRequest):
    operation: Literal["edit"]
    expected_version: int = Field(ge=0, strict=True)
    field: FieldName
    value: str = Field(max_length=24000, strict=True)


class UnlockRequest(RoomRequest):
    operation: Literal["unlock"]
    expected_version: int = Field(ge=0, strict=True)
    field: FieldName


class ResumeRequest(RoomRequest):
    operation: Literal["resume"]
    expected_version: int = Field(ge=0, strict=True)


FieldPatch = Annotated[Union[EditRequest, UnlockRequest, ResumeRequest], Field(discriminator="operation")]


class ProcessedCursor(BaseModel):
    count: int
    last_segment_id: UUID | None = None


class DraftResponse(ScribeSnapshot):
    can_resume: bool
    room_name: str
    appointment_id: UUID
    session_started_at: datetime
    model: str
    prompt_version: str
    processed_cursor: ProcessedCursor
    storage_error: Literal["persistence_unavailable"] | None = None


class UnchangedResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    unchanged: Literal[True]
