"""Validated scribe defaults without importing application settings or clients."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ScribeConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)

    provider: Literal["ollama", "gemini"] = "ollama"
    allow_external_llm: bool = False
    rpm_budget: int = Field(default=10, ge=1)
    min_interval_sec: float = Field(default=4.0, ge=0)
    debounce_sec: float = Field(default=1.0, ge=0)
    request_timeout_sec: float = Field(default=45.0, gt=0)
    max_retries: int = Field(default=1, ge=0, le=1)
    backoff_base_sec: float = Field(default=5.0, gt=0)
    backoff_max_sec: float = Field(default=120.0, gt=0)
    backoff_jitter_ratio: float = Field(default=0.1, ge=0, le=1)
    context_segments: int = Field(default=12, ge=0)
    max_input_chars: int = Field(default=60_000, ge=1)
    max_output_chars: int = Field(default=24_000, ge=1)
    max_consecutive_deferrals: int = Field(default=12, ge=1)
    max_deferral_minutes: float = Field(default=10.0, gt=0)

    @classmethod
    def from_settings(cls, settings):
        """Read only explicit scribe settings; never initialize the global app."""
        return cls(**{
            name: getattr(settings, "SCRIBE_" + {
                "provider": "LLM_PROVIDER",
                "rpm_budget": "LLM_RPM_BUDGET",
            }.get(name, name.upper()))
            for name in cls.model_fields
        })
