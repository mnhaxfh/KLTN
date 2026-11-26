import asyncio
import uuid
from urllib.parse import unquote, urlparse

import boto3
from botocore.client import Config
from botocore.exceptions import BotoCoreError, ClientError
from app.core.config import settings

_s3 = boto3.client(
    "s3",
    endpoint_url=f"{'https' if settings.MINIO_USE_SSL else 'http'}://{settings.MINIO_ENDPOINT}",
    aws_access_key_id=settings.MINIO_ACCESS_KEY,
    aws_secret_access_key=settings.MINIO_SECRET_KEY,
    config=Config(signature_version="s3v4"),
)

# PDF checks can run under a database row lock. Bound storage time and retries.
_pdf_s3 = boto3.client(
    "s3",
    endpoint_url=f"{'https' if settings.MINIO_USE_SSL else 'http'}://{settings.MINIO_ENDPOINT}",
    aws_access_key_id=settings.MINIO_ACCESS_KEY,
    aws_secret_access_key=settings.MINIO_SECRET_KEY,
    config=Config(signature_version="s3v4", connect_timeout=3, read_timeout=5,
                  retries={"total_max_attempts": 1}),
)


class PdfObjectMissing(Exception):
    pass


class PdfStorageUnavailable(Exception):
    pass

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
    return f"s3://{settings.MINIO_BUCKET_MEDICAL_IMAGES}/{key}"

async def upload_medical_image(file_bytes: bytes, content_type: str) -> str:
    return await asyncio.to_thread(_upload_sync, file_bytes, content_type)


def parse_medical_image_reference(storage_reference: str) -> tuple[str, str]:
    """Accept new s3:// references and legacy MinIO HTTP URLs."""
    parsed = urlparse(storage_reference)
    if parsed.scheme == "s3":
        bucket = parsed.netloc
        key = unquote(parsed.path.lstrip("/"))
    elif parsed.scheme in ("http", "https"):
        path_parts = unquote(parsed.path).lstrip("/").split("/", 1)
        if len(path_parts) != 2:
            raise ValueError("Invalid medical image reference")
        bucket, key = path_parts
    else:
        raise ValueError("Unsupported medical image reference")

    if bucket != settings.MINIO_BUCKET_MEDICAL_IMAGES or not key or ".." in key.split("/"):
        raise ValueError("Invalid medical image reference")
    return bucket, key


def download_medical_image(storage_reference: str) -> tuple[bytes, str | None]:
    bucket, key = parse_medical_image_reference(storage_reference)
    response = _s3.get_object(Bucket=bucket, Key=key)
    stream = response["Body"]
    try:
        return stream.read(), response.get("ContentType")
    finally:
        stream.close()


async def create_internal_download_url(storage_reference: str) -> str:
    bucket, key = parse_medical_image_reference(storage_reference)
    return await asyncio.to_thread(
        _s3.generate_presigned_url,
        "get_object",
        Params={"Bucket": bucket, "Key": key},
        ExpiresIn=300,
    )


# ── PDF storage helpers ────────────────────────────────────────────────────────

def _ensure_pdf_bucket():
    buckets = [b["Name"] for b in _s3.list_buckets()["Buckets"]]
    if settings.MINIO_BUCKET_MEDICAL_PDFS not in buckets:
        try:
            _s3.create_bucket(Bucket=settings.MINIO_BUCKET_MEDICAL_PDFS)
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "BucketAlreadyOwnedByYou":
                raise


def _upload_pdf_sync(file_bytes: bytes) -> str:
    _ensure_pdf_bucket()
    key = f"{uuid.uuid4()}.pdf"
    _s3.put_object(
        Bucket=settings.MINIO_BUCKET_MEDICAL_PDFS,
        Key=key,
        Body=file_bytes,
        ContentType="application/pdf",
    )
    return f"s3://{settings.MINIO_BUCKET_MEDICAL_PDFS}/{key}"


async def upload_pdf(file_bytes: bytes) -> str:
    try:
        return await asyncio.to_thread(_upload_pdf_sync, file_bytes)
    except (BotoCoreError, ClientError, OSError) as exc:
        raise PdfStorageUnavailable from exc


async def delete_pdf(storage_reference: str) -> None:
    """Remove a newly uploaded PDF that could not be attached to a record."""
    bucket, key = parse_pdf_reference(storage_reference)
    await asyncio.to_thread(_s3.delete_object, Bucket=bucket, Key=key)


def parse_pdf_reference(storage_reference: str) -> tuple[str, str]:
    """Accept s3:// and legacy HTTP URLs for PDF objects."""
    parsed = urlparse(storage_reference)
    if parsed.scheme == "s3":
        bucket = parsed.netloc
        key = unquote(parsed.path.lstrip("/"))
    elif parsed.scheme in ("http", "https"):
        path_parts = unquote(parsed.path).lstrip("/").split("/", 1)
        if len(path_parts) != 2:
            raise ValueError("Invalid PDF reference")
        bucket, key = path_parts
    else:
        raise ValueError("Unsupported PDF reference")

    if bucket != settings.MINIO_BUCKET_MEDICAL_PDFS:
        raise ValueError("Invalid PDF reference: wrong bucket")
    if not key or ".." in key.split("/") or not key.endswith(".pdf"):
        raise ValueError("Invalid PDF reference: key must end with .pdf")
    return bucket, key


def _read_pdf_object(read, storage_reference):
    try:
        bucket, key = parse_pdf_reference(storage_reference)
        return read(Bucket=bucket, Key=key)
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("NoSuchKey", "NotFound", "404"):
            raise PdfObjectMissing from exc
        raise PdfStorageUnavailable from exc
    except (BotoCoreError, OSError, ValueError) as exc:
        raise PdfStorageUnavailable from exc


async def pdf_exists(storage_reference: str) -> bool:
    try:
        response = await asyncio.to_thread(_read_pdf_object, _pdf_s3.head_object, storage_reference)
    except PdfObjectMissing:
        return False
    return response["ContentLength"] > 0


def download_pdf(storage_reference: str) -> tuple[bytes, str]:
    def read_pdf(**kwargs):
        stream = _pdf_s3.get_object(**kwargs)["Body"]
        try:
            return stream.read()
        finally:
            stream.close()

    body = _read_pdf_object(read_pdf, storage_reference)
    if not body:
        raise PdfObjectMissing
    return body, "application/pdf"
