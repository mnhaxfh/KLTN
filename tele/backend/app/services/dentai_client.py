"""
dentAI API Client — Tele BE gọi sang dentAI BE theo Hợp đồng 12.
- Trao đổi vé SSO (sso/exchange)
- Lấy ngữ cảnh lâm sàng (clinical-context)
- Lấy vé tải ảnh (asset download-ticket)
"""
import logging
import hashlib
import hmac
import json
import time
import uuid
from urllib.parse import quote, urlsplit
from typing import Any, Optional
from datetime import datetime
import httpx
from fastapi import HTTPException, status
from pydantic import BaseModel, Field, model_validator

from app.core.config import settings

logger = logging.getLogger(__name__)


class SsoSessionSubject(BaseModel):
    external_user_id: str
    display_name: str
    role: str
    legacy_report_name: str | None = Field(default=None, max_length=255)
    security_version: int = 0
    session_id: uuid.UUID | None = None
    display_email: str | None = None
    profile_observed_at: str | None = None
    phone_number: str | None = Field(default=None, max_length=20)
    phone_version: int | None = Field(default=None, ge=1, strict=True)

    @model_validator(mode="after")
    def contact_fields_match(self):
        has_phone = "phone_number" in self.model_fields_set
        has_version = "phone_version" in self.model_fields_set
        if has_phone != has_version or (has_version and self.phone_version is None):
            raise ValueError("Số liên hệ cần có phiên bản nguồn đi kèm.")
        return self


class AccountStateResponse(BaseModel):
    external_user_id: str
    version: int = Field(ge=0, strict=True)
    active: bool = Field(strict=True)
    role: str


class ClinicalContextRef(BaseModel):
    case_id: Optional[str] = None
    image_id: Optional[str] = None


class SsoExchangeResponse(BaseModel):
    session_subject: SsoSessionSubject
    purpose: str  # "booking" | "join_room"
    appointment_ref: Optional[str] = None
    clinical_context_ref: Optional[ClinicalContextRef] = None
    expires_at: str
    provision_only: bool = False


class BrowserSessionState(BaseModel):
    session_id: uuid.UUID
    external_user_id: str
    security_version: int = Field(ge=0, strict=True)
    role: str
    expires_at: str
    server_time: str
    # Tùy chọn để tương thích với dentAI runtime cũ. Chỉ dùng cho hiển thị.
    display_name: str | None = None
    display_email: str | None = None
    profile_observed_at: str | None = None

    @model_validator(mode="after")
    def validate_deadline(self):
        expires = datetime.fromisoformat(self.expires_at.replace("Z", "+00:00"))
        now = datetime.fromisoformat(self.server_time.replace("Z", "+00:00"))
        if not expires.tzinfo or not now.tzinfo or expires <= now:
            raise ValueError("Phiên không có hạn hợp lệ.")
        return self


class AssetInfo(BaseModel):
    asset_id: str
    kind: str
    download_ticket_endpoint: str
    download_url: Optional[str] = None


class AiResultData(BaseModel):
    case_id: Optional[str] = None
    image_id: Optional[str] = None
    analyzed_at: Optional[str] = None
    summary: Optional[str] = None
    confidence_percent: Optional[int] = None
    assets: list[AssetInfo] = []


class ClinicalContextResponse(BaseModel):
    appointment_id: str
    patient_external_id: Optional[str] = None
    disclaimer: Optional[str] = None
    ai_result: Optional[AiResultData] = None


class DentAIClient:
    """Client giao tiếp Server-to-Server với dentAI Backend"""

    def __init__(self, base_url: Optional[str] = None, service_token: Optional[str] = None):
        self.base_url = (base_url or settings.DENTAI_API_BASE_URL).rstrip("/")
        self.service_token = service_token or settings.TELEMEDICINE_SERVICE_TOKEN
        self.timeout = 10.0

    def _get_headers(self, request_id: Optional[str] = None, extra_headers: Optional[dict[str, str]] = None) -> dict[str, str]:
        req_id = request_id or str(uuid.uuid4())
        headers = {
            "Authorization": f"Bearer {self.service_token}",
            "X-Request-ID": req_id,
            "Accept": "application/json",
            "Content-Type": "application/json",
        }
        if extra_headers:
            headers.update(extra_headers)
        return headers

    async def _session_request(self, operation: str, payload: dict) -> BrowserSessionState:
        # Không ghi body/token/grant vào log, không theo chuyển hướng mang credential.
        try:
            async with httpx.AsyncClient(timeout=3.0, follow_redirects=False) as client:
                response = await client.post(self.base_url + "/api/v1/integrations/telemedicine/sessions/" + operation + "/",
                                             json=payload, headers=self._get_headers())
            if response.status_code in (400, 401, 403, 409, 410):
                try:
                    error = response.json()
                    code = error.get("code") if isinstance(error, dict) else None
                except ValueError:
                    code = None
                if not isinstance(code, str):
                    code = None
                if response.status_code == 401 and operation == "exchange" and code in {
                    "session_expired", "session_revoked", "session_upgrade_required", "session_grant_invalid"
                }:
                    # Trình duyệt gọi renew có thể gửi sid bất kỳ. Chỉ báo vé bị từ chối,
                    # không tiết lộ tình trạng phiên được chỉ định trong yêu cầu.
                    raise HTTPException(401, {"code": "session_grant_invalid",
                                              "message": "Vé gia hạn không còn hợp lệ."})
                if response.status_code == 401 and operation in {"state", "activity"} and code in {
                    "session_expired", "session_revoked"
                }:
                    # Caller đã có danh tính xác minh từ JWT/vé hoặc từ bản ghi cuộc gọi.
                    raise HTTPException(401, {"code": code, "session_id": payload["session_id"],
                                              "message": "Phiên chung đã hết hạn hoặc bị thu hồi."})
                if response.status_code == 403 and operation == "exchange" and code == "session_audience_invalid":
                    raise HTTPException(403, "Vé không thuộc ứng dụng này.")
                # 401/403 của service credential/scope không phải logout người dùng.
                # Mã lỗi không rõ từ backend cũ cũng phải fail closed như lỗi dịch vụ.
                raise HTTPException(503, "Chưa xác minh được phiên chung với dentAI.")
            response.raise_for_status()
            result = BrowserSessionState.model_validate(response.json())
            if str(result.session_id) != payload["session_id"]:
                raise ValueError("session_mismatch")
            return result
        except HTTPException:
            raise
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(503, "Chưa xác minh được phiên chung với dentAI.") from exc

    async def exchange_session_grant(self, *, grant: str, session_id: str, audience: str) -> BrowserSessionState:
        return await self._session_request("exchange", {"grant": grant, "session_id": session_id, "audience": audience})

    async def get_session_state(self, session_id: str, external_user_id: str, security_version: int, role: str) -> BrowserSessionState:
        result = await self._session_request("state", {"session_id": session_id, "external_user_id": external_user_id,
                                                     "security_version": security_version, "role": role})
        if (result.external_user_id, result.security_version, result.role) != (external_user_id, security_version, role):
            raise HTTPException(401, "Phiên không thuộc tài khoản hiện tại.")
        return result

    async def touch_call_session(self, session_id: str, external_user_id: str, security_version: int, role: str) -> BrowserSessionState:
        return await self._session_request("activity", {"session_id": session_id, "external_user_id": external_user_id,
                                                        "security_version": security_version, "role": role})

    async def get_account_state(self, external_user_id: str) -> AccountStateResponse:
        path = "/api/v1/integrations/telemedicine/accounts/" + quote(external_user_id, safe="") + "/state/"
        try:
            async with httpx.AsyncClient(timeout=2.0, follow_redirects=False) as client:
                response = await client.get(self.base_url + path, headers=self._get_headers())
            if response.status_code == 404:
                raise HTTPException(401, "Tài khoản liên kết không còn hiệu lực.")
            response.raise_for_status()
            state = AccountStateResponse.model_validate(response.json())
            if state.external_user_id != external_user_id or state.version < 0:
                raise ValueError("invalid_account_state")
            return state
        except HTTPException:
            raise
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(503, "Chưa xác minh được trạng thái tài khoản với dentAI.") from exc

    async def shared_notifications(self, user, action, **fields):
        payload = {"external_user_id": user.external_user_id, "security_version": user.security_version,
                   "role": user.role.value, "action": action, **fields}
        raw = json.dumps(payload).encode("utf-8")
        timestamp = str(int(time.time()))
        signature = hmac.new(settings.TELEMEDICINE_WEBHOOK_SECRET.encode(),
            b"notifications.shared\n" + timestamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
        try:
            async with httpx.AsyncClient(timeout=5.0, follow_redirects=False) as client:
                response = await client.post(self.base_url + "/api/v1/integrations/telemedicine/notifications/",
                    content=raw, headers={"Content-Type": "application/json", "X-Notification-Time": timestamp,
                                          "X-Notification-Signature": signature})
            if response.status_code == 404:
                raise HTTPException(404, "Không tìm thấy thông báo.")
            if response.status_code == 403:
                raise HTTPException(401, "Phiên liên kết không còn hiệu lực.")
            response.raise_for_status()
            value = response.json()
            if not isinstance(value, dict):
                raise ValueError()
            return value
        except HTTPException:
            raise
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(503, "Chưa cập nhật được hộp thư chung. Vui lòng thử lại.") from exc

    async def get_doctor_emails(self, external_user_ids: list[str]) -> dict[str, str]:
        if not 1 <= len(external_user_ids) <= 100:
            raise ValueError("doctor directory requires 1–100 IDs")
        try:
            async with httpx.AsyncClient(timeout=2.0, follow_redirects=False) as client:
                response = await client.post(
                    self.base_url + "/api/v1/integrations/telemedicine/sync/doctor-directory/",
                    json={"external_user_ids": external_user_ids}, headers=self._get_headers(),
                )
            response.raise_for_status()
            body = response.json()
            emails = body.get("emails") if isinstance(body, dict) else None
            if not isinstance(emails, dict) or any(
                key not in external_user_ids or not isinstance(value, str) or len(value) > 254
                for key, value in emails.items()
            ):
                raise ValueError("invalid doctor directory")
            return emails
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(503, "Chưa cập nhật được email bác sĩ từ dentAI.") from exc

    async def get_appointment_metadata(self, appointment_ids: list[str]) -> dict:
        """Read bounded display metadata, without clinical text or media URLs."""
        if not 1 <= len(appointment_ids) <= 100:
            raise ValueError("appointment metadata requires 1–100 IDs")
        try:
            async with httpx.AsyncClient(timeout=2.0, follow_redirects=False) as client:
                response = await client.post(
                    self.base_url + "/api/v1/integrations/telemedicine/sync/manifest",
                    json={"appointment_ids": appointment_ids}, headers=self._get_headers(),
                )
            response.raise_for_status()
            body = response.json()
            if not isinstance(body, dict) or not isinstance(body.get("appointments"), dict):
                raise ValueError("invalid appointment metadata")
            return body["appointments"]
        except (httpx.HTTPError, ValueError) as exc:
            raise HTTPException(503, "Chưa cập nhật được thông tin lịch từ dentAI.") from exc

    async def _download_image(self, path: str, *, service_auth: bool) -> tuple[bytes, str]:
        try:
            async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=False) as client:
                res = await client.get(self.base_url + path, headers=self._get_headers() if service_auth else {})
        except httpx.RequestError as exc:
            raise HTTPException(504, "Không thể tải ảnh từ dentAI.") from exc
        if res.status_code != 200:
            raise HTTPException(404 if res.status_code in (403, 404, 410) else 502, "Ảnh dentAI không khả dụng.")
        content_type = res.headers.get("content-type", "").split(";")[0]
        if content_type not in ("image/jpeg", "image/png", "image/webp"):
            raise HTTPException(502, "Định dạng ảnh dentAI không hợp lệ.")
        return res.content, content_type

    async def download_patient_image(self, external_user_id: str, image_ref: str) -> tuple[bytes, str]:
        path = f"/api/v1/integrations/telemedicine/patients/{quote(external_user_id, safe='')}/images/{quote(image_ref, safe='')}"
        return await self._download_image(path, service_auth=True)

    async def download_asset(self, asset_id: str) -> tuple[bytes, str]:
        url = await self.create_download_ticket(asset_id)
        path = urlsplit(url).path
        prefix = "/api/v1/integrations/telemedicine/files/download/"
        if not path.startswith(prefix) or not path[len(prefix):] or "/" in path[len(prefix):]:
            raise HTTPException(502, "Vé tải ảnh không hợp lệ.")
        # The supplied public hostname is never fetched; consume on the internal API.
        return await self._download_image(path, service_auth=False)

    async def exchange_sso_ticket(self, ticket: str, request_id: Optional[str] = None, *, audience: str | None = None) -> SsoExchangeResponse:
        """
        Đổi ticket SSO một lần dùng lấy session_subject từ dentAI.
        POST /api/v1/integrations/telemedicine/sso/exchange
        """
        url = f"{self.base_url}/api/v1/integrations/telemedicine/sso/exchange"
        headers = self._get_headers(request_id)
        payload = {"ticket": ticket}
        if audience:
            payload["audience"] = audience

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.post(url, json=payload, headers=headers)
        except httpx.RequestError as exc:
            logger.error("Lỗi mạng khi kết nối dentAI SSO exchange: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=f"Không thể kết nối đến dentAI: {exc}",
            )

        if res.status_code == 200:
            return SsoExchangeResponse(**res.json())
        elif res.status_code == 400:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payload vé SSO không hợp lệ.")
        elif res.status_code in (401, 403):
            try:
                code = res.json().get("code")
            except (ValueError, AttributeError):
                code = None
            if code == "session_invalid":
                raise HTTPException(401, "Phiên SSO không còn hiệu lực. Vui lòng đăng nhập lại từ dentAI.")
            if code == "wrong_audience":
                raise HTTPException(403, "Vé SSO không thuộc ứng dụng đích.")
            logger.error("dentAI từ chối token dịch vụ: status=%d", res.status_code)
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Lỗi xác thực dịch vụ với dentAI.")
        elif res.status_code == 404:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vé SSO không tồn tại.")
        elif res.status_code == 409:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Vé SSO đã được sử dụng.")
        elif res.status_code == 410:
            raise HTTPException(status_code=status.HTTP_410_GONE, detail="Vé SSO đã hết hạn (quá 3 phút).")
        elif res.status_code == 503:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Dịch vụ dentAI chưa cấu hình secret tích hợp.")
        else:
            raise HTTPException(status_code=res.status_code, detail=f"dentAI trả về lỗi: {res.text}")

    async def get_patient_ai_history(self, external_user_id: str, request_id: Optional[str] = None, *, strict=False) -> list[dict[str, Any]]:
        """Lấy các ca AI đã hoàn tất của bệnh nhân từ dentAI."""
        url = f"{self.base_url}/api/v1/integrations/telemedicine/patients/{external_user_id}/ai-history"
        headers = self._get_headers(request_id)
        headers["X-Request-ID"] = request_id or str(uuid.uuid4())
        headers["Accept"] = "application/json"

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.get(url, headers=headers)
        except httpx.RequestError as exc:
            logger.warning("dentai_history category=connection_failed error_type=%s", type(exc).__name__)
            if strict:
                raise HTTPException(503, "Chưa đồng bộ được bệnh án dentAI; vui lòng thử lại.") from exc
            return []

        if res.status_code == 200:
            try:
                data = res.json()
                if isinstance(data, list) and all(isinstance(item, dict) for item in data):
                    return data
            except ValueError:
                pass
            if strict:
                raise HTTPException(502, "Dữ liệu bệnh án dentAI chưa hợp lệ; vui lòng thử lại.")
            return []
        if strict:
            raise HTTPException(503, "Chưa đồng bộ được bệnh án dentAI; vui lòng thử lại.")
        if res.status_code in (404, 503):
            return []
        logger.warning("dentai_history category=upstream_failed status=%d", res.status_code)
        return []

    async def get_clinical_context(self, appointment_id: str, request_id: Optional[str] = None) -> ClinicalContextResponse:
        """
        Lấy ngữ cảnh lâm sàng / kết quả AI của một cuộc hẹn từ dentAI.
        GET /api/v1/integrations/telemedicine/appointments/{appointment_id}/clinical-context
        Header bắt buộc: X-Telemedicine-Appointment-ID
        """
        url = f"{self.base_url}/api/v1/integrations/telemedicine/appointments/{appointment_id}/clinical-context"
        headers = self._get_headers(
            request_id=request_id,
            extra_headers={"X-Telemedicine-Appointment-ID": appointment_id}
        )

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.get(url, headers=headers)
        except httpx.RequestError as exc:
            logger.error("Lỗi mạng khi lấy clinical context từ dentAI: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=f"Không thể kết nối đến dentAI: {exc}",
            )

        if res.status_code == 200:
            return ClinicalContextResponse(**res.json())
        elif res.status_code == 404:
            return ClinicalContextResponse(appointment_id=appointment_id, ai_result=None)
        elif res.status_code in (401, 403):
            logger.error("dentAI từ chối token dịch vụ khi lấy clinical context: %s", res.text)
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Lỗi xác thực quyền với dentAI.")
        else:
            raise HTTPException(status_code=res.status_code, detail=f"dentAI trả về lỗi: {res.text}")

    async def create_download_ticket(self, asset_id: str, request_id: Optional[str] = None) -> str:
        """
        Xin URL tải file ảnh một lần dùng (hạn 5 phút).
        POST /api/v1/integrations/telemedicine/files/{asset_id}/download-ticket
        Trả về download_url trực tiếp.
        """
        url = f"{self.base_url}/api/v1/integrations/telemedicine/files/{asset_id}/download-ticket"
        headers = self._get_headers(request_id)

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                res = await client.post(url, headers=headers)
        except httpx.RequestError as exc:
            logger.error("Lỗi mạng khi xin vé tải file từ dentAI: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=f"Không thể kết nối đến dentAI: {exc}",
            )

        if res.status_code in (200, 201):
            data = res.json()
            return data.get("download_url", "")
        else:
            logger.error("Lỗi xin download ticket: status=%d body=%s", res.status_code, res.text)
            raise HTTPException(status_code=res.status_code, detail=f"Lỗi xin vé tải ảnh từ dentAI: {res.text}")
