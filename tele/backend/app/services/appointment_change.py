"""ĐC-01: chỉ quản lý yêu cầu, không đổi lịch/slot hoặc cấp quyền khám."""
import hashlib
import json
import logging
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import and_, case, func, select, update
from sqlalchemy.exc import DBAPIError

from app.core.access_policy import require_allowed_identity, require_eligible_doctor
from app.models.appointment import Appointment
from app.models.appointment_change import (AppointmentChangeRequest as ChangeRequest,
    AppointmentChangeProposal as Proposal, AppointmentChangeEvent as Event)
from app.models.doctor import Doctor
from app.models.user import User, UserRole
from app.schemas.appointment_change import (ChangeRequestPublicOut, ChangeRequestStaffOut,
    ChangeRequestDetailOut, ChangeEventOut, ChangeRequestPage)
from app.services.appointment_doctor_change import doctor_change_blockers
from app.utils.datetime import as_utc_datetime, as_vietnam_datetime


ACTIVE = ("open", "in_progress")
logger = logging.getLogger(__name__)
PUBLIC_MESSAGES = {
    "doctor_change": "Có đề nghị điều chỉnh bác sĩ phụ trách. Lễ tân sẽ liên hệ để thống nhất phương án.",
    "reschedule": "Có đề nghị điều chỉnh giờ khám. Lễ tân sẽ liên hệ để thống nhất phương án.",
    "cancel": "Có đề nghị lễ tân xem xét hủy lịch. Lịch hiện tại chưa bị hủy.",
}


def change_request_now():
    return datetime.now(timezone.utc)


class AppointmentChangeService:
    def __init__(self, db):
        self.db = db
        self._events = []

    @staticmethod
    def _actor(user):
        return user.id, user.role, user.security_version

    @staticmethod
    def _visible(row, appointment, actor):
        uid, role, _ = actor
        return (role == UserRole.receptionist
                or role == UserRole.patient and appointment.patient_id == uid
                or role == UserRole.doctor and appointment.doctor_id == uid)

    @staticmethod
    def _current(row, appointment):
        return (getattr(appointment.status, "value", appointment.status) == "confirmed"
                and row.expected_schedule_revision == appointment.schedule_revision
                and row.original_doctor_id == appointment.doctor_id
                and as_utc_datetime(row.original_scheduled_at) == as_utc_datetime(appointment.scheduled_at)
                and row.original_duration_minutes == appointment.duration_minutes)

    def _statement(self, actor):
        uid, role, _ = actor
        query = select(ChangeRequest, Appointment).join(Appointment, Appointment.id == ChangeRequest.appointment_id)
        if role == UserRole.patient:
            return query.where(Appointment.patient_id == uid)
        if role == UserRole.doctor:
            # Bác sĩ mới cần đọc được kết quả đã bàn giao. _out/detail vẫn
            # chỉ trả phần công khai nếu người đọc không phải người tạo.
            return query.where(Appointment.doctor_id == uid)
        if role == UserRole.receptionist:
            return query
        raise HTTPException(403, "Vai trò không được truy cập yêu cầu điều chỉnh.")

    async def _load(self, ident, actor):
        item = (await self.db.execute(self._statement(actor).where(ChangeRequest.id == ident))).first()
        if item is None:
            raise HTTPException(404, "Không tìm thấy yêu cầu điều chỉnh.")
        return item

    async def _lock_actor(self, actor):
        uid, role, version = actor
        user = await self.db.scalar(select(User).where(User.id == uid).with_for_update(of=User)
                                    .execution_options(populate_existing=True))
        if user is None or not user.is_active or user.role != role or user.security_version != version:
            raise HTTPException(401, "Tài khoản hoặc phiên đăng nhập không còn hợp lệ.")
        require_allowed_identity(user)
        if role == UserRole.doctor:
            await self.db.execute(select(Doctor.doctor_id).where(Doctor.doctor_id == uid)
                                  .with_for_update(of=Doctor, key_share=True))
            await require_eligible_doctor(self.db, uid)

    async def _lock_appointment(self, ident):
        appointment = await self.db.scalar(select(Appointment).where(Appointment.id == ident)
            .with_for_update(of=Appointment).execution_options(populate_existing=True))
        if appointment is None:
            raise HTTPException(404, "Không tìm thấy lịch hẹn.")
        return appointment

    async def _require_requestable(self, appointment):
        state = getattr(appointment.status, "value", appointment.status)
        if state != "confirmed" or as_utc_datetime(appointment.scheduled_at) <= change_request_now():
            raise HTTPException(409, "Chỉ xử lý yêu cầu cho lịch đã xác nhận và chưa đến giờ khám.")
        blockers = await doctor_change_blockers(self.db, [appointment.id])
        if appointment.id in blockers:
            raise HTTPException(409, "Lịch đã có phiên gọi hoặc nội dung khám, không thể điều chỉnh theo luồng này.")

    def _out(self, row, appointment, actor):
        current = self._current(row, appointment)
        data = dict(id=row.id, appointment_id=row.appointment_id, kind=row.kind,
            status="superseded" if not current and row.status in ACTIVE else row.status,
            patient_message=row.patient_message or PUBLIC_MESSAGES[row.kind],
            original_scheduled_at=as_vietnam_datetime(row.original_scheduled_at),
            original_duration_minutes=row.original_duration_minutes, version=row.version,
            is_current=current, created_at=as_vietnam_datetime(row.created_at),
            updated_at=as_vietnam_datetime(row.updated_at), server_time=as_vietnam_datetime(change_request_now()))
        if actor[1] == UserRole.patient or actor[1] == UserRole.doctor and row.requested_by_id != actor[0]:
            return ChangeRequestPublicOut(**data)
        return ChangeRequestStaffOut(**data, reason_internal=row.reason_internal, is_urgent=row.is_urgent,
            expected_schedule_revision=row.expected_schedule_revision, original_doctor_id=row.original_doctor_id,
            requested_by_id=row.requested_by_id, received_by_id=row.received_by_id)

    def _event(self, row, actor_id, action, note=None):
        event = Event(id=uuid4(), request_id=row.id, version=row.version, actor_id=actor_id,
                      action=action, note_internal=note)
        self.db.add(event)
        self._events.append(event)

    async def _notifications(self, appointment, old_doctor_id, action, *, event=None):
        from app.services.appointment_change_notifications import stage_notifications
        return await stage_notifications(self.db, appointment, old_doctor_id, action,
            event=event or (self._events[-1] if self._events else None))

    async def _publish(self, notifications):
        from app.services.appointment_change_notifications import publish_notifications
        self._events.clear()
        await publish_notifications(self.db, notifications)

    async def _end_proposals(self, row, status):
        await self.db.execute(update(Proposal).where(Proposal.request_id == row.id,
            Proposal.status == "awaiting_patient").values(status=status))

    async def _finish(self, row, appointment, actor, *, validate=False):
        await self.db.flush()
        await self.db.refresh(row)
        result = self._out(row, appointment, actor)
        actions = dict(created="change_requested", received="change_received",
                       rejected="change_request_rejected", withdrawn="change_request_withdrawn",
                       superseded="change_superseded")
        notifications = []
        for event in self._events:
            event_request = await self.db.get(ChangeRequest, event.request_id)
            notifications.extend(await self._notifications(appointment, event_request.original_doctor_id,
                actions[event.action], event=event))
        if validate:
            await self._require_requestable(appointment)
        await self.db.commit()
        self._events.clear()
        await self._publish(notifications)
        return result

    async def _rollback(self, exc):
        await self.db.rollback()
        self._events.clear()
        if isinstance(exc, DBAPIError) and getattr(exc.orig, "sqlstate", None) in {"23505", "40P01", "40001"}:
            raise HTTPException(409, "Yêu cầu vừa được xử lý đồng thời. Vui lòng tải lại.") from exc
        if isinstance(exc, DBAPIError):
            # DBAPIError có thể chứa SQL/params với lý do nội bộ. Không đưa
            # ngoại lệ gốc đến middleware đang ghi traceback.
            logger.warning("Chưa lưu được yêu cầu điều chỉnh; loại lỗi=%s", type(exc).__name__)
            raise HTTPException(503, "Chưa lưu được yêu cầu. Vui lòng tải lại và thử lại với cùng khóa yêu cầu.") from None

    async def create(self, appointment_id, payload, key, user):
        actor = self._actor(user)
        if actor[1] not in (UserRole.doctor, UserRole.receptionist):
            raise HTTPException(403, "Chỉ bác sĩ phụ trách hoặc lễ tân được gửi yêu cầu.")
        digest = hashlib.sha256(json.dumps({"appointment_id": str(appointment_id),
            **payload.model_dump(mode="json")}, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        try:
            appointment = await self._lock_appointment(appointment_id)
            if actor[1] == UserRole.doctor and appointment.doctor_id != actor[0]:
                raise HTTPException(404, "Không tìm thấy lịch hẹn.")
            await self._lock_actor(actor)
            previous = await self.db.scalar(select(ChangeRequest).where(
                ChangeRequest.requested_by_id == actor[0], ChangeRequest.request_key == key))
            if previous is not None:
                if previous.payload_hash != digest:
                    raise HTTPException(409, "Khóa yêu cầu đã được dùng với nội dung khác.")
                return await self._finish(previous, appointment, actor)
            if payload.expected_schedule_revision != appointment.schedule_revision:
                raise HTTPException(409, "Lịch hẹn đã thay đổi. Vui lòng tải lại trước khi gửi yêu cầu.")
            await self._require_requestable(appointment)
            active = await self.db.scalar(select(ChangeRequest).where(
                ChangeRequest.appointment_id == appointment_id, ChangeRequest.status.in_(ACTIVE)).with_for_update())
            if active is not None:
                if self._current(active, appointment):
                    raise HTTPException(409, "Lịch này đã có yêu cầu đang được xử lý.")
                active.status, active.version = "superseded", active.version + 1
                self._event(active, actor[0], "superseded")
                await self._end_proposals(active, "superseded")
                await self.db.flush()
            row = ChangeRequest(id=uuid4(), appointment_id=appointment_id, requested_by_id=actor[0],
                request_key=key, payload_hash=digest, kind=payload.kind,
                expected_schedule_revision=appointment.schedule_revision, original_doctor_id=appointment.doctor_id,
                original_scheduled_at=appointment.scheduled_at, original_duration_minutes=appointment.duration_minutes,
                reason_internal=payload.reason_internal, patient_message=payload.patient_message,
                is_urgent=payload.is_urgent, status="open", version=0)
            self.db.add(row)
            await self.db.flush()
            self._event(row, actor[0], "created")
            return await self._finish(row, appointment, actor, validate=True)
        except Exception as exc:
            await self._rollback(exc)
            raise

    async def detail(self, ident, user):
        actor = self._actor(user)
        row, appointment = await self._load(ident, actor)
        history = None
        if actor[1] == UserRole.receptionist or actor[1] == UserRole.doctor and row.requested_by_id == actor[0]:
            events = (await self.db.scalars(select(Event).where(Event.request_id == row.id)
                                           .order_by(Event.version))).all()
            history = [ChangeEventOut(version=e.version, action=e.action, actor_id=e.actor_id,
                note_internal=e.note_internal, created_at=as_vietnam_datetime(e.created_at)) for e in events]
        return ChangeRequestDetailOut(request=self._out(row, appointment, actor), history=history)

    async def list(self, user, *, appointment_id=None, status=None, kind=None, limit=50, offset=0):
        actor = self._actor(user)
        query = self._statement(actor)
        if appointment_id is not None:
            query = query.where(ChangeRequest.appointment_id == appointment_id)
        if status is not None:
            current = and_(Appointment.status == "confirmed",
                ChangeRequest.expected_schedule_revision == Appointment.schedule_revision,
                ChangeRequest.original_doctor_id == Appointment.doctor_id,
                ChangeRequest.original_scheduled_at == Appointment.scheduled_at,
                ChangeRequest.original_duration_minutes == Appointment.duration_minutes)
            effective_status = case((and_(ChangeRequest.status.in_(ACTIVE), ~current), "superseded"),
                                    else_=ChangeRequest.status)
            query = query.where(effective_status == status)
        if kind is not None:
            query = query.where(ChangeRequest.kind == kind)
        total = await self.db.scalar(select(func.count()).select_from(query.subquery()))
        rows = (await self.db.execute(query.order_by(ChangeRequest.created_at.desc(), ChangeRequest.id)
                                      .limit(limit).offset(offset))).all()
        return ChangeRequestPage(items=[self._out(row, appointment, actor) for row, appointment in rows],
                                 total=total, limit=limit, offset=offset)

    async def act(self, ident, action, payload, user):
        actor = self._actor(user)
        allowed = UserRole.doctor if action == "withdrawn" else UserRole.receptionist
        if actor[1] != allowed:
            raise HTTPException(403, "Bạn không có quyền thực hiện thao tác này.")
        try:
            initial, _ = await self._load(ident, actor)
            appointment = await self._lock_appointment(initial.appointment_id)
            await self._lock_actor(actor)
            row = await self.db.scalar(select(ChangeRequest).where(ChangeRequest.id == ident)
                .with_for_update().execution_options(populate_existing=True))
            if not self._visible(row, appointment, actor):
                raise HTTPException(404, "Không tìm thấy yêu cầu điều chỉnh.")
            if action == "withdrawn" and row.requested_by_id != actor[0]:
                raise HTTPException(403, "Chỉ người tạo được rút yêu cầu.")
            if not self._current(row, appointment):
                raise HTTPException(409, "Lịch hẹn đã thay đổi; yêu cầu cũ không còn hiệu lực.")
            target = "in_progress" if action == "received" else action
            last_actor = row.requested_by_id if action == "withdrawn" else row.received_by_id
            if (row.status == target and last_actor == actor[0]
                    and payload.expected_request_version in {row.version, row.version - 1}):
                if action == "rejected":
                    note = await self.db.scalar(select(Event.note_internal).where(
                        Event.request_id == row.id, Event.version == row.version))
                    if note != payload.note_internal or (payload.patient_message and payload.patient_message != row.patient_message):
                        raise HTTPException(409, "Yêu cầu đã được từ chối với nội dung khác. Vui lòng tải lại.")
                return await self._finish(row, appointment, actor)
            if row.version != payload.expected_request_version:
                raise HTTPException(409, "Yêu cầu đã thay đổi. Vui lòng tải lại.")
            if row.status not in ACTIVE or action == "received" and row.status != "open":
                raise HTTPException(409, "Yêu cầu không còn ở trạng thái cho phép thao tác.")
            if action == "rejected" and row.received_by_id not in {None, actor[0]}:
                raise HTTPException(409, "Yêu cầu đang do lễ tân khác xử lý. Vui lòng tải lại.")
            if action == "received":
                await self._require_requestable(appointment)
            row.status, row.version = target, row.version + 1
            if action != "withdrawn":
                row.received_by_id = actor[0]
            if action == "rejected":
                if payload.patient_message:
                    row.patient_message = payload.patient_message
                await self._end_proposals(row, "withdrawn")
            elif action == "withdrawn":
                await self._end_proposals(row, "withdrawn")
            self._event(row, actor[0], action, getattr(payload, "note_internal", None))
            return await self._finish(row, appointment, actor, validate=action == "received")
        except Exception as exc:
            await self._rollback(exc)
            raise
