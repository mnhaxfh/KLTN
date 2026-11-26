"""
SSO Consume — Tele BE đổi vé SSO một lần dùng theo Hợp đồng 12.
Server Telemedicine gọi dentAI BE để exchange ticket, tạo session riêng.

Endpoint: POST /api/v1/auth/sso/consume
"""
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from typing import Literal
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, hash_password
from app.core.config import settings
from app.db.session import get_db
from app.models.user import User, UserRole
from app.models.patient import Patient
from app.models.doctor import Doctor, ApprovalStatus
from app.models.receptionist import Receptionist
from app.models.account_state import DentAIAccountState
from app.repositories.patient_repository import PatientRepository
from app.repositories.doctor_repository import DoctorRepository
from app.schemas.auth import UserOut
from app.services.dentai_client import DentAIClient
from app.services.account_state import apply_snapshot
from app.services.patient_contact import apply_patient_contact
from app.services.display_profile import user_out
from app.utils.appointment_navigation import focused_appointment_path

router = APIRouter(prefix="/auth", tags=["SSO"])


class SSOConsumeRequest(BaseModel):
    ticket: str
    next: str | None = None
    audience: Literal["patient", "staff"] | None = None


class SSOConsumeResponse(BaseModel):
    access_token: str | None
    token_type: str = "bearer"
    user: UserOut
    purpose: str
    appointment_ref: str | None = None
    clinical_context_ref: dict | None = None
    target_url: str
    session_id: str | None = None


@router.post("/sso/consume", response_model=SSOConsumeResponse)
async def sso_consume(payload: SSOConsumeRequest, db: AsyncSession = Depends(get_db)):
    """
    Đổi vé SSO theo Hợp đồng 12:
    1. Nhận ticket từ client (qua query param hoặc body).
    2. Tele BE gọi dentAI BE server-to-server để exchange ticket.
    3. Tìm hoặc tạo User theo external_user_id (không phụ thuộc email).
    4. Tạo Tele JWT và tính target_url chuyển hướng.
    """
    dentai_client = DentAIClient()
    exchange_data = await dentai_client.exchange_sso_ticket(payload.ticket, audience=payload.audience)

    subject = exchange_data.session_subject
    if settings.unified_sessions_enabled and not exchange_data.provision_only and not subject.session_id:
        raise HTTPException(401, "Vui lòng đăng nhập lại một lần để chuyển sang phiên chung.")
    if exchange_data.provision_only and subject.role != "doctor":
        raise HTTPException(403, "Vé khai báo hồ sơ không hợp lệ.")
    if subject.session_id:
        expected_audience = "patient" if subject.role == "patient" else "staff"
        if payload.audience != expected_audience:
            raise HTTPException(403, "Vé không thuộc ứng dụng đích.")
        await dentai_client.get_session_state(str(subject.session_id), subject.external_user_id,
                                             subject.security_version, subject.role)
    external_id = subject.external_user_id.strip()
    display_name = (subject.display_name or "").strip()
    authority = await dentai_client.get_account_state(external_id)
    if not authority.active or authority.version != subject.security_version or authority.role != subject.role:
        raise HTTPException(403, "Tài khoản đã thay đổi trạng thái; vui lòng đăng nhập lại.")
    await apply_snapshot(authority, db)
    state = await db.scalar(select(DentAIAccountState).where(
        DentAIAccountState.external_user_id == external_id).with_for_update())
    if state is None or not state.active or state.version != subject.security_version:
        raise HTTPException(403, "Tài khoản đã thay đổi trạng thái; vui lòng đăng nhập lại.")

    # 1. Tìm user theo external_user_id & identity_source
    result = await db.execute(
        select(User).where(
            User.identity_source == "dentai",
            User.external_user_id == external_id,
        ).with_for_update().execution_options(populate_existing=True)
    )
    user = result.scalar_one_or_none()

    patient_repo = PatientRepository(db)
    doctor_repo = DoctorRepository(db)
    profile_full_name: str | None = None
    doctor_approval_status: str | None = None

    if user is None:
        role_map = {
            "patient": UserRole.patient,
            "doctor": UserRole.doctor,
            "receptionist": UserRole.receptionist,
            "admin": UserRole.admin,
        }
        user_role = role_map.get(subject.role.lower(), UserRole.patient)

        user = User(
            id=uuid.uuid4(),
            email=f"{external_id.lower()}@dentai.local",
            hashed_password=hash_password(str(uuid.uuid4())),
            role=user_role,
            is_active=True,
            security_version=subject.security_version,
            external_user_id=external_id,
            identity_source="dentai",
        )
        db.add(user)
        await db.flush()

        if user_role == UserRole.patient:
            patient = Patient(patient_id=user.id, full_name=external_id)
            db.add(patient)
        elif user_role == UserRole.doctor:
            doctor = Doctor(
                doctor_id=user.id,
                full_name=display_name or external_id,
                approval_status=ApprovalStatus.approved,
            )
            db.add(doctor)
            profile_full_name = doctor.full_name
            doctor_approval_status = doctor.approval_status.value
        elif user_role == UserRole.receptionist:
            receptionist = Receptionist(
                receptionist_id=user.id,
                full_name=display_name or external_id,
            )
            db.add(receptionist)
            profile_full_name = receptionist.full_name

    else:
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Tài khoản đã bị vô hiệu hoá",
            )
        if getattr(user, "security_version", 0) != subject.security_version:
            raise HTTPException(409, "Trạng thái tài khoản đang đồng bộ; vui lòng thử lại.")
        if user.role.value != subject.role:
            raise HTTPException(409, "Vai trò tài khoản đang đồng bộ; vui lòng thử lại.")
        if user.role == UserRole.patient:
            patient = await patient_repo.get_by_id(user.id, for_update=True)
            if patient is None:
                patient = Patient(patient_id=user.id, full_name=external_id)
                db.add(patient)
        elif user.role == UserRole.doctor:
            doctor = await doctor_repo.get_by_id(user.id)
            if doctor:
                if display_name:
                    doctor.full_name = display_name
                profile_full_name = doctor.full_name
                doctor_approval_status = (
                    doctor.approval_status.value if doctor.approval_status else None
                )
            else:
                doctor = Doctor(doctor_id=user.id, full_name=display_name or external_id,
                                approval_status=ApprovalStatus.approved)
                db.add(doctor)
                profile_full_name = doctor.full_name
                doctor_approval_status = "approved"
        elif user.role == UserRole.receptionist:
            receptionist = await db.get(Receptionist, user.id)
            if receptionist is None:
                receptionist = Receptionist(receptionist_id=user.id, full_name=display_name or external_id)
                db.add(receptionist)
            elif display_name:
                receptionist.full_name = display_name
            profile_full_name = receptionist.full_name

    if user.role == UserRole.patient:
        for field, value in patient.dentai_name_changes(display_name, subject.legacy_report_name).items():
            setattr(patient, field, value)
        profile_full_name = patient.full_name
        apply_patient_contact(patient, subject.phone_number, subject.phone_version)

    # Recheck after provisioning; a concurrent lock must not issue a usable session.
    authority = await dentai_client.get_account_state(external_id)
    if not authority.active or authority.version != subject.security_version or authority.role != user.role.value:
        raise HTTPException(403, "Tài khoản đã thay đổi trạng thái; vui lòng đăng nhập lại.")
    if subject.session_id:
        await dentai_client.get_session_state(str(subject.session_id), external_id, subject.security_version, subject.role)
    await db.commit()

    # 2. Sinh JWT token
    tele_token = None
    if not exchange_data.provision_only:
        tele_token = create_access_token(str(user.id), user.role.value, getattr(user, "security_version", 0),
                                         session_id=str(subject.session_id) if subject.session_id else None)

    # 3. Xác định target_url theo purpose
    target_url = "/book" if user.role == UserRole.patient else "/appointments"
    if exchange_data.purpose == "join_room" and exchange_data.appointment_ref:
        target_url = f"/call/{exchange_data.appointment_ref}"
    elif exchange_data.purpose == "booking":
        target_url = "/book" if user.role == UserRole.patient else "/appointments"
        params = []
        if exchange_data.clinical_context_ref:
            ctx = exchange_data.clinical_context_ref
            if ctx.case_id:
                params.append(f"dental_case_ref={ctx.case_id}")
            if ctx.image_id:
                params.append(f"dental_image_ref={ctx.image_id}")
        if params:
            target_url += "?" + "&".join(params)

    if user.role in {UserRole.receptionist, UserRole.admin} and payload.next == "/receptionist/schedules":
        target_url = payload.next
    elif user.role == UserRole.doctor and exchange_data.purpose == "booking" and payload.next in {"/appointments", "/schedule"}:
        target_url = payload.next
    elif (
        user.role == UserRole.patient
        and exchange_data.purpose == "booking"
        and not exchange_data.clinical_context_ref
        and payload.next in {"/", "/book", "/appointments"}
    ):
        # Vé có ca bệnh luôn mở đặt lịch để giữ nguyên ảnh/kết quả đã chọn.
        target_url = payload.next

    if (exchange_data.purpose == "booking" and not exchange_data.clinical_context_ref
            and user.role in {UserRole.patient, UserRole.doctor, UserRole.receptionist}
            and focused_appointment_path(payload.next)):
        target_url = payload.next

    clinical_ref_dict = (
        exchange_data.clinical_context_ref.model_dump()
        if exchange_data.clinical_context_ref
        else None
    )

    return SSOConsumeResponse(
        access_token=tele_token,
        token_type="bearer",
        user=user_out(user, display=subject, full_name=profile_full_name,
                      approval_status=doctor_approval_status),
        purpose=exchange_data.purpose,
        appointment_ref=exchange_data.appointment_ref,
        clinical_context_ref=clinical_ref_dict,
        target_url=target_url,
        session_id=str(subject.session_id) if subject.session_id else None,
    )
