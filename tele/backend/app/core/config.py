from datetime import time
from typing import Literal
from pydantic_settings import BaseSettings
from pydantic import Field, SecretStr
from app.services.live_scribe.config import ScribeConfig

_scribe_defaults = ScribeConfig()

SLOT_DURATION_MINUTES = 30
DEFAULT_WORK_START = time(8, 0)
DEFAULT_WORK_END   = time(20, 0)

# Khung giờ nghỉ trưa cố định — slot trong khoảng này tạo ra với status BLOCKED
LUNCH_BREAK_START = time(11, 0)
LUNCH_BREAK_END   = time(14, 0)
class Settings(BaseSettings):
    APP_NAME: str = "Telehealth AI Backend"
    APP_ENV: str = "development"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"

    # Retired Tele features are closed even when their URL is known.
    TELE_LEGACY_AI_ENABLED: bool = False
    TELE_LOCAL_ADMIN_ENABLED: bool = False
    TELE_LOCAL_AUTH_ENABLED: bool = False

    # Postgres
    POSTGRES_USER: str = ""
    POSTGRES_PASSWORD: str = ""
    POSTGRES_DB: str = ""
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432

    DATABASE_URL: str

    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 360
    UNIFIED_SESSIONS_ENABLED: bool = False
    UNIFIED_SESSIONS_REQUIRED: bool = False

    @property
    def unified_sessions_enabled(self) -> bool:
        return self.UNIFIED_SESSIONS_ENABLED or self.UNIFIED_SESSIONS_REQUIRED
    APPOINTMENT_GRACE_MINUTES: int = Field(default=10, ge=0, le=240)

    # Llama / Ollama
    LLAMA_API_URL: str = "http://localhost:11434/api/chat"
    LLAMA_MODEL: str = "llama3.2"
    LLAMA_TIMEOUT_SECONDS: int = 120
    LLAMA_EXTRACTION_TIMEOUT_SECONDS: int = 180
    LLAMA_CHAT_THINK: bool = False
    LLAMA_EXTRACTION_THINK: bool = False
    # Live drafting is independent of the existing transcript summarize path.
    LIVE_SCRIBE_ENABLED: bool = False
    SCRIBE_LLM_PROVIDER: str = _scribe_defaults.provider
    SCRIBE_ALLOW_EXTERNAL_LLM: bool = _scribe_defaults.allow_external_llm
    SCRIBE_LLM_RPM_BUDGET: int = Field(default=_scribe_defaults.rpm_budget, ge=1)
    SCRIBE_MIN_INTERVAL_SEC: float = Field(default=_scribe_defaults.min_interval_sec, ge=0, allow_inf_nan=False)
    SCRIBE_DEBOUNCE_SEC: float = Field(default=_scribe_defaults.debounce_sec, ge=0, allow_inf_nan=False)
    SCRIBE_REQUEST_TIMEOUT_SEC: float = Field(default=_scribe_defaults.request_timeout_sec, gt=0, allow_inf_nan=False)
    SCRIBE_MAX_RETRIES: int = Field(default=_scribe_defaults.max_retries, ge=0, le=1)
    SCRIBE_BACKOFF_BASE_SEC: float = Field(default=_scribe_defaults.backoff_base_sec, gt=0, allow_inf_nan=False)
    SCRIBE_BACKOFF_MAX_SEC: float = Field(default=_scribe_defaults.backoff_max_sec, gt=0, allow_inf_nan=False)
    SCRIBE_BACKOFF_JITTER_RATIO: float = Field(default=_scribe_defaults.backoff_jitter_ratio, ge=0, le=1, allow_inf_nan=False)
    SCRIBE_CONTEXT_SEGMENTS: int = Field(default=_scribe_defaults.context_segments, ge=0)
    SCRIBE_MAX_INPUT_CHARS: int = Field(default=_scribe_defaults.max_input_chars, ge=1)
    SCRIBE_MAX_OUTPUT_CHARS: int = Field(default=_scribe_defaults.max_output_chars, ge=1)
    SCRIBE_MAX_CONSECUTIVE_DEFERRALS: int = Field(default=_scribe_defaults.max_consecutive_deferrals, ge=1)
    SCRIBE_MAX_DEFERRAL_MINUTES: float = Field(default=_scribe_defaults.max_deferral_minutes, gt=0, allow_inf_nan=False)
    SCRIBE_MAX_SESSIONS: int = Field(default=128, ge=1)
    SCRIBE_RESUME_INTERVAL_SEC: float = Field(default=30.0, gt=0, allow_inf_nan=False)
    SCRIBE_GEMINI_API_KEY: str = ""
    SCRIBE_GEMINI_MODEL: str = ""
    # Fallback construction is opt-in and independent of the primary provider.
    LLM_FALLBACK_ENABLED: bool = False
    LLM_FALLBACK_PROVIDER: Literal["", "groq", "openai", "openai_compatible"] = ""
    FALLBACK_BASE_URL: str = ""
    FALLBACK_API_KEY: SecretStr = Field(default=SecretStr(""), repr=False)
    FALLBACK_MODEL: str = ""
    FALLBACK_RESPONSE_FORMAT: Literal["auto", "json_schema", "json_object"] = "auto"
    FALLBACK_REASONING_EFFORT: Literal["", "none", "default", "minimal", "low", "medium", "high", "xhigh", "max"] = "low"
    LLM_FALLBACK_FAILURE_THRESHOLD: int = Field(default=2, ge=1)
    LLM_FALLBACK_PROBE_INTERVAL_SEC: float = Field(default=60.0, gt=0, allow_inf_nan=False)
    LLM_FALLBACK_PROBE_SUCCESSES: int = Field(default=2, ge=1)
    LLM_FALLBACK_PROBE_TIMEOUT_SEC: float = Field(default=10.0, gt=0, allow_inf_nan=False)
    LLM_FALLBACK_BACKOFF_MAX_SEC: float = Field(default=30.0, gt=0, allow_inf_nan=False)
    SCRIBE_BATCH_SIZE: int = Field(default=4, ge=1)
    USE_HARDCODED_SYSTEM_PROMPT: bool = False  # Test mode: dùng prompt từ prompts.py thay vì DB
    # MinIO
    MINIO_ENDPOINT: str = "localhost:9000"
    MINIO_ACCESS_KEY: str
    MINIO_SECRET_KEY: str
    MINIO_BUCKET: str = "medical-images"
    MINIO_BUCKET_MEDICAL_IMAGES: str = "medical-images"
    MINIO_BUCKET_MEDICAL_PDFS: str = "medical-pdfs"
    MINIO_USE_SSL: bool = False
    MINIO_PUBLIC_URL: str = "http://localhost:9000"

    # LiveKit
    LIVEKIT_URL: str = "ws://localhost:7880"
    LIVEKIT_PUBLIC_URL: str = "ws://localhost:7880"
    LIVEKIT_API_KEY: str
    LIVEKIT_API_SECRET: str

    # Internal service-to-service auth (agent worker → backend)
    INTERNAL_API_SECRET: str

    # Default LLM model dùng cho summarize transcript
    LLAMA_DEFAULT_MODEL: str = "qwen3.5:2b"

    # Firebase
    FIREBASE_CREDENTIALS_PATH: str = "/app/secrets/firebase-service-account.json"

    # Tích hợp dentAI theo Hợp đồng 12 (Enterprise Integration)
    DENTAI_API_BASE_URL: str = "http://localhost:8002"
    TELEMEDICINE_SERVICE_TOKEN: str
    TELEMEDICINE_WEBHOOK_SECRET: str
    TELEMEDICINE_BASE_URL: str = "http://localhost:5173"
    WEBHOOK_POLL_SECONDS: float = 2.0
    WEBHOOK_BATCH_SIZE: int = 20
    WEBHOOK_LEASE_SECONDS: int = 60
    WEBHOOK_HTTP_TIMEOUT_SECONDS: float = 10.0
    WEBHOOK_RETRY_MAX_SECONDS: int = 900
    WEBHOOK_RECONCILE_SECONDS: int = 3600
    WEBHOOK_RECONCILE_ENABLED: bool = False

    class Config:
        env_file = ".env"

settings = Settings()
