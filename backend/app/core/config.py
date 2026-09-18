from datetime import time
from pydantic_settings import BaseSettings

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

    # Postgres
    POSTGRES_USER: str = ""
    POSTGRES_PASSWORD: str = ""
    POSTGRES_DB: str = ""
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432

    DATABASE_URL: str

    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60

    # Llama / Ollama
    LLAMA_API_URL: str = "http://localhost:11434/api/chat"
    LLAMA_MODEL: str = "llama3.2"
    LLAMA_TIMEOUT_SECONDS: int = 120
    LLAMA_EXTRACTION_TIMEOUT_SECONDS: int = 180
    LLAMA_CHAT_THINK: bool = False
    LLAMA_EXTRACTION_THINK: bool = False
    USE_HARDCODED_SYSTEM_PROMPT: bool = False  # Test mode: dùng prompt từ prompts.py thay vì DB
    # MinIO
    MINIO_ENDPOINT: str = "localhost:9000"
    MINIO_ACCESS_KEY: str = "minioadmin"
    MINIO_SECRET_KEY: str = "minioadmin"
    MINIO_BUCKET: str = "medical-images"
    MINIO_BUCKET_MEDICAL_IMAGES: str = "medical-images"
    MINIO_USE_SSL: bool = False
    MINIO_PUBLIC_URL: str = "http://localhost:9000"

    # LiveKit
    LIVEKIT_URL: str = "ws://localhost:7880"
    LIVEKIT_API_KEY: str = "devkey"
    LIVEKIT_API_SECRET: str = "devsecret_doi_thanh_chuoi_dai_it_nhat_32_ky_tu"

    # Internal service-to-service auth (agent worker → backend)
    INTERNAL_API_SECRET: str = "change-me-internal-secret"

    # Default LLM model dùng cho summarize transcript
    LLAMA_DEFAULT_MODEL: str = "qwen3.5:2b"

    # Firebase
    FIREBASE_CREDENTIALS_PATH: str = "/app/secrets/firebase-service-account.json"

    # SSO Bridge với dentAI
    BRIDGE_SECRET: str = "change-me-bridge-secret-min-32-chars"
    DENTAI_FE_URL: str = "http://localhost:3001"
    # URL public của dentAI media — dùng để build annotated image URL gửi sang Tele
    DENTAI_MEDIA_URL: str = "http://localhost:8002/media"

    class Config:
        env_file = ".env"

settings = Settings()