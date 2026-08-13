import boto3, uuid, asyncio
from botocore.client import Config
from app.core.config import settings

_s3 = boto3.client(
    "s3",
    endpoint_url=f"{'https' if settings.MINIO_USE_SSL else 'http'}://{settings.MINIO_ENDPOINT}",
    aws_access_key_id=settings.MINIO_ACCESS_KEY,
    aws_secret_access_key=settings.MINIO_SECRET_KEY,
    config=Config(signature_version="s3v4"),
)

def _ensure_bucket():
    buckets = [b["Name"] for b in _s3.list_buckets()["Buckets"]]
    if settings.MINIO_BUCKET_MEDICAL_IMAGES not in buckets:
        _s3.create_bucket(Bucket=settings.MINIO_BUCKET_MEDICAL_IMAGES)

def _upload_sync(file_bytes: bytes, content_type: str) -> str:
    _ensure_bucket()
    key = f"{uuid.uuid4()}.jpg"
    _s3.put_object(
        Bucket=settings.MINIO_BUCKET_MEDICAL_IMAGES, Key=key,
        Body=file_bytes, ContentType=content_type,
    )
    return f"{settings.MINIO_PUBLIC_URL}/{settings.MINIO_BUCKET_MEDICAL_IMAGES}/{key}"

async def upload_medical_image(file_bytes: bytes, content_type: str) -> str:
    return await asyncio.to_thread(_upload_sync, file_bytes, content_type)