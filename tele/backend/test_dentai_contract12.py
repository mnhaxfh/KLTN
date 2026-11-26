"""
Kiểm thử tự động cho tích hợp Telemedicine ↔ dentAI theo Hợp đồng 12.
Chạy trực tiếp bằng python: .\venv\Scripts\python.exe test_dentai_contract12.py
"""
import asyncio
import hashlib
import hmac
import json
import sys
import uuid
from datetime import datetime, timezone

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

from app.core.config import settings
from app.services.dentai_webhook import DentAIWebhookService
from app.services.dentai_client import DentAIClient


def test_hmac_signature_matching_dentai():
    """
    Kiểm tra thuật toán ký HMAC-SHA256 của Telemedicine khớp 100%
    với hàm xác thực chữ ký bên backend của dentAI.
    """
    secret = "test_shared_webhook_secret_xyz123"
    webhook_service = DentAIWebhookService(webhook_secret=secret)

    timestamp = "2026-09-22T10:00:00Z"
    payload = {
        "event_id": "evt_01J8F2PBX5VWKMSKTD4J7RH0MX",
        "type": "appointment.updated",
        "occurred_at": timestamp,
        "data": {
            "appointment_id": "tm_appt_8021",
            "patient_external_id": "dentai_user_184",
            "status": "confirmed",
        },
    }

    raw_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    # 1. Telemedicine ký
    tele_signature = webhook_service.compute_signature(timestamp, raw_bytes)

    # 2. Logic xác thực phía dentAI (từ apps/telemedicine/authentication.py)
    # expected = "sha256=" + hmac.new(
    #     settings.TELEMEDICINE_WEBHOOK_SECRET.encode("utf-8"),
    #     f"{timestamp}.".encode("utf-8") + raw_body,
    #     hashlib.sha256,
    # ).hexdigest()
    dentai_expected = "sha256=" + hmac.new(
        secret.encode("utf-8"),
        f"{timestamp}.".encode("utf-8") + raw_bytes,
        hashlib.sha256,
    ).hexdigest()

    assert tele_signature == dentai_expected, f"Chữ ký không khớp!\nTele: {tele_signature}\nDent: {dentai_expected}"
    print("✅ Test 1 Passed: Chữ ký HMAC-SHA256 của Telemedicine khớp 100% với dentAI!")


def test_dentai_client_headers():
    """Kiểm tra headers của DentAIClient sinh ra đúng chuẩn Hợp đồng 12"""
    client = DentAIClient(service_token="test_token_456")
    custom_uuid = str(uuid.uuid4())
    headers = client._get_headers(request_id=custom_uuid)

    assert headers["Authorization"] == "Bearer test_token_456"
    assert headers["X-Request-ID"] == custom_uuid
    assert headers["Content-Type"] == "application/json"
    print("✅ Test 2 Passed: Headers của DentAIClient đúng chuẩn Hợp đồng 12!")


def test_fastapi_routes_registered():
    """Kiểm tra các router và endpoint mới đã được đăng ký trong FastAPI app"""
    from app.main import app

    openapi_schema = app.openapi()
    paths = openapi_schema.get("paths", {})

    # Kiểm tra endpoint SSO consume mới
    assert "/api/v1/auth/sso/consume" in paths, f"Thiếu /api/v1/auth/sso/consume trong {list(paths.keys())}"
    # Kiểm tra endpoint clinical-context mới
    assert "/api/v1/appointments/{appointment_id}/clinical-context" in paths, f"Thiếu clinical-context trong {list(paths.keys())}"

    print("✅ Test 3 Passed: Các endpoint mới (/sso/consume, /clinical-context) đã được đăng ký thành công trên FastAPI!")


if __name__ == "__main__":
    test_hmac_signature_matching_dentai()
    test_dentai_client_headers()
    test_fastapi_routes_registered()
    print("\n🎉 Tất cả 3 bài test kiểm thử tích hợp Hợp đồng 12 đều THÀNH CÔNG!")
