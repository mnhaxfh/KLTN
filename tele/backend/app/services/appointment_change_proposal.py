"""ĐC-02: quyết định và lịch chính thức được ghi trong cùng giao dịch."""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select, update

from app.core.access_policy import require_allowed_identity, require_eligible_doctor
from app.core.appointment_change_policy import proposal_confirmation_deadline
from app.models.appointment import Appointment
from app.models.appointment_change import (AppointmentChangeRequest as ChangeRequest,
    AppointmentChangeProposal as Proposal, AppointmentChangeDecision as Decision,
    AppointmentChangeOperation as Operation)
from app.models.doctor import Doctor
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot, SlotStatus
from app.models.medical_record import MedicalRecord
from app.models.patient import Patient
from app.models.receptionist import Receptionist
from app.models.user import User, UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.slot_repository import SlotRepository
from app.schemas.appointment_change_proposal import ProposalOut, DecisionReceipt, ProviderCancelOut
from app.services.appointment_change import AppointmentChangeService, ACTIVE
from app.services.appointment_change_lifecycle import close_change_requests
from app.services.appointment_doctor_change import AppointmentDoctorChangeService, doctor_change_blockers
from app.services.dentai_webhook import DentAIWebhookService
from app.utils.datetime import as_utc_datetime, as_slot_datetime, as_vietnam_datetime
from app.utils.phone import normalize_contact_phone

def proposal_now():
    return datetime.now(timezone.utc)


class AppointmentChangeProposalService(AppointmentChangeService):
    async def options(self, appointment_id, target_date, user):
        """Chỉ gợi ý, không giữ chỗ. Gửi và áp dụng vẫn tái kiểm tra độc lập."""
        from app.schemas.appointment_change_proposal import ProposalOptionsOut, ProposalOption
        actor = self._actor(user)
        self._staff(actor)
        if target_date.year >= 9999:
            raise HTTPException(422, "Ngày đề xuất nằm ngoài phạm vi hỗ trợ.")
        appointment = await self.db.get(Appointment, appointment_id)
        if appointment is None:
            raise HTTPException(404, "Không tìm thấy lịch hẹn.")
        await self._unexamined(appointment)
        problem = await AppointmentDoctorChangeService(AppointmentRepository(self.db), SlotRepository(self.db),
            self.db, proposal_now).old_slot_problem(appointment)
        if problem:
            raise HTTPException(409, problem)
        day_start = datetime.combine(target_date, datetime.min.time())
        candidates = (await self.db.execute(SlotRepository(self.db)._available_slots()
            .with_only_columns(DoctorTimeSlot.start_time, DoctorTimeSlot.end_time,
                               Doctor.doctor_id, Doctor.full_name, DoctorSchedule.start_time, DoctorSchedule.end_time)
            .where(DoctorTimeSlot.start_time >= day_start,
                   DoctorTimeSlot.start_time < day_start + timedelta(days=1))
            .order_by(Doctor.full_name, Doctor.doctor_id, DoctorTimeSlot.start_time))).all()
        busy = (await self.db.execute(select(Appointment.scheduled_at, Appointment.duration_minutes).where(
            Appointment.patient_id == appointment.patient_id, Appointment.id != appointment.id,
            Appointment.status.in_(("pending", "confirmed", "rescheduled"))))).all()
        options = []
        for start, end, doctor_id, name, work_start, work_end in candidates:
            if end - start != timedelta(minutes=appointment.duration_minutes) or end.date() != start.date():
                continue
            if doctor_id == appointment.doctor_id and start == as_slot_datetime(appointment.scheduled_at):
                continue
            if start.time() < work_start or end.time() > work_end:
                continue
            if any(start < as_slot_datetime(t) + timedelta(minutes=d) and as_slot_datetime(t) < end for t, d in busy):
                continue
            deadline = proposal_confirmation_deadline(appointment.scheduled_at, as_vietnam_datetime(start))
            options.append(ProposalOption(doctor_id=doctor_id, doctor_name=name,
                scheduled_at=as_vietnam_datetime(start), expires_at=as_vietnam_datetime(deadline)))
        now = proposal_now()
        return ProposalOptionsOut(appointment_id=appointment.id, schedule_revision=appointment.schedule_revision,
            server_time=now, options=[p for p in options if as_utc_datetime(p.expires_at) >= now])

    async def _lock_users(self, actor, appointment, doctor_id=None):
        ids = {actor[0], appointment.patient_id, appointment.doctor_id}
        if doctor_id:
            ids.add(doctor_id)
        users = {u.id: u for u in (await self.db.scalars(select(User).where(User.id.in_(ids))
            .order_by(User.id).with_for_update(of=User).execution_options(populate_existing=True))).all()}
        user = users.get(actor[0])
        if user is None or not user.is_active or user.role != actor[1] or user.security_version != actor[2]:
            raise HTTPException(401, "Tài khoản hoặc phiên đăng nhập không còn hợp lệ.")
        require_allowed_identity(user)
        return users

    @staticmethod
    def _can_read(appointment, actor):
        return (actor[1] == UserRole.receptionist
                or actor[1] == UserRole.patient and actor[0] == appointment.patient_id
                or actor[1] == UserRole.doctor and actor[0] == appointment.doctor_id)

    async def _bundle(self, ident, actor, *, proposal=False, doctor_id=None):
        if proposal:
            initial = (await self.db.execute(select(Proposal, ChangeRequest).join(ChangeRequest,
                Proposal.request_id == ChangeRequest.id).where(Proposal.id == ident))).first()
            if initial is None:
                raise HTTPException(404, "Không tìm thấy phương án.")
            initial_proposal, initial_request = initial
            target_id = initial_proposal.doctor_id
        else:
            initial_request = await self.db.get(ChangeRequest, ident)
            if initial_request is None:
                raise HTTPException(404, "Không tìm thấy yêu cầu.")
            target_id = doctor_id
        appointment = await self._lock_appointment(initial_request.appointment_id)
        if not self._can_read(appointment, actor):
            raise HTTPException(404, "Không tìm thấy yêu cầu hoặc phương án.")
        users = await self._lock_users(actor, appointment, target_id)
        row = await self.db.scalar(select(ChangeRequest).where(ChangeRequest.id == initial_request.id)
            .with_for_update().execution_options(populate_existing=True))
        prop = None
        if proposal:
            prop = await self.db.scalar(select(Proposal).where(Proposal.id == ident).with_for_update()
                                        .execution_options(populate_existing=True))
        return row, prop, appointment, users

    @staticmethod
    def _staff(actor):
        if actor[1] != UserRole.receptionist:
            raise HTTPException(403, "Chỉ lễ tân được thực hiện thao tác này.")

    def _current_request(self, row, appointment):
        if row.status not in ACTIVE or not self._current(row, appointment):
            raise HTTPException(409, "Yêu cầu không còn phù hợp với lịch chính thức. Vui lòng tải lại.")

    async def _unexamined(self, appointment):
        if getattr(appointment.status, "value", appointment.status) != "confirmed":
            raise HTTPException(409, "Chỉ xử lý lịch đã xác nhận, chưa kết thúc.")
        blockers = await doctor_change_blockers(self.db, [appointment.id])
        if appointment.id in blockers:
            raise HTTPException(409, blockers[appointment.id])

    @staticmethod
    def _deadline(row, prop):
        # Tính lại từ dữ liệu chính thức, không tin cột hạn hay loại do client khai.
        return min(as_utc_datetime(prop.expires_at),
                   proposal_confirmation_deadline(row.original_scheduled_at, prop.scheduled_at))

    async def _operation(self, actor, key, action, target, payload):
        digest = hashlib.sha256(json.dumps(dict(action=action, target=str(target),
            payload=payload.model_dump(mode="json")), sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        existing = await self.db.scalar(select(Operation).where(Operation.actor_id == actor[0],
                                                                  Operation.request_key == key))
        if existing is not None and existing.payload_hash != digest:
            raise HTTPException(409, "Khóa yêu cầu đã được dùng với nội dung khác.")
        return existing, digest

    def _remember(self, appointment, actor, key, action, digest, result_id):
        self.db.add(Operation(appointment_id=appointment.id, actor_id=actor[0], request_key=key,
                              operation=action, payload_hash=digest, result_id=result_id))

    async def _out_proposal(self, prop, row, appointment):
        names = dict((await self.db.execute(select(Doctor.doctor_id, Doctor.full_name).where(
            Doctor.doctor_id.in_({row.original_doctor_id, prop.doctor_id})))).all())
        decision = await self.db.scalar(select(Decision).where(Decision.proposal_id == prop.id))
        receipt = None
        if decision:
            name = await self.db.scalar(select(Receptionist.full_name).where(
                Receptionist.receptionist_id == decision.actor_id)) if decision.on_behalf else "Bệnh nhân"
            receipt = DecisionReceipt(choice=decision.choice, channel=decision.channel,
                on_behalf=decision.on_behalf, actor_id=decision.actor_id,
                actor_name=name or "Lễ tân", created_at=as_vietnam_datetime(decision.created_at))
        state = prop.status
        if state == "awaiting_patient":
            state = ("superseded" if row.status not in ACTIVE or not self._current(row, appointment)
                     else "expired" if proposal_now() > self._deadline(row, prop) else state)
        return ProposalOut(id=prop.id, request_id=row.id, appointment_id=appointment.id,
            version=prop.version, status=state, original_doctor_id=row.original_doctor_id,
            original_doctor_name=names.get(row.original_doctor_id, "Bác sĩ"),
            original_scheduled_at=as_vietnam_datetime(row.original_scheduled_at),
            doctor_id=prop.doctor_id, doctor_name=names.get(prop.doctor_id, "Bác sĩ"),
            scheduled_at=as_vietnam_datetime(prop.scheduled_at), duration_minutes=prop.duration_minutes,
            expires_at=as_vietnam_datetime(self._deadline(row, prop)), patient_message=prop.patient_message,
            schedule_revision=appointment.schedule_revision, server_time=proposal_now(), decision=receipt)

    async def list_proposals(self, request_id, user):
        actor = self._actor(user)
        row = await self.db.get(ChangeRequest, request_id)
        appointment = await self.db.get(Appointment, row.appointment_id) if row else None
        if appointment is None or not self._can_read(appointment, actor):
            raise HTTPException(404, "Không tìm thấy yêu cầu.")
        # Số phiên bản có thể tăng lâu dài; luôn trả tối đa 100 bản gần nhất.
        props = (await self.db.scalars(select(Proposal).where(Proposal.request_id == row.id)
                                      .order_by(Proposal.version.desc()).limit(100))).all()
        return [await self._out_proposal(p, row, appointment) for p in props]

    async def detail_proposal(self, ident, user):
        actor = self._actor(user)
        prop = await self.db.get(Proposal, ident)
        row = await self.db.get(ChangeRequest, prop.request_id) if prop else None
        appointment = await self.db.get(Appointment, row.appointment_id) if row else None
        if appointment is None or not self._can_read(appointment, actor):
            raise HTTPException(404, "Không tìm thấy phương án.")
        return await self._out_proposal(prop, row, appointment)

    async def _lock_schedules(self, appointment, doctor_id, start):
        await self.db.execute(select(Doctor.doctor_id).where(Doctor.doctor_id.in_(
            {appointment.doctor_id, doctor_id})).order_by(Doctor.doctor_id)
            .with_for_update(of=Doctor, key_share=True))
        await self.db.execute(select(DoctorSchedule).where(DoctorSchedule.doctor_id.in_(
            {appointment.doctor_id, doctor_id}), DoctorSchedule.work_date.in_(
            {as_slot_datetime(appointment.scheduled_at).date(), as_slot_datetime(start).date()}))
            .order_by(DoctorSchedule.id).with_for_update(of=DoctorSchedule)
            .execution_options(populate_existing=True))

    async def _old_slot(self, appointment):
        slot = await self.db.scalar(select(DoctorTimeSlot).where(DoctorTimeSlot.id == appointment.slot_id)
            .with_for_update(of=DoctorTimeSlot).execution_options(populate_existing=True))
        problem = await AppointmentDoctorChangeService(AppointmentRepository(self.db), SlotRepository(self.db),
            self.db, proposal_now).old_slot_problem(appointment)
        if problem:
            raise HTTPException(409, problem)
        return slot

    async def _finish_proposal(self, prop, row, appointment, notifications, *, validate=False):
        await self.db.flush()
        await self.db.refresh(prop)
        result = await self._out_proposal(prop, row, appointment)
        if validate:
            await self._unexamined(appointment)
            if proposal_now() > self._deadline(row, prop):
                raise HTTPException(409, "Đã hết hạn xác nhận phương án. Lịch cũ được giữ nguyên.")
        await self.db.commit()
        await self._publish(notifications)
        return result

    async def create_proposal(self, request_id, payload, key, user):
        actor = self._actor(user)
        self._staff(actor)
        try:
            row, _, appointment, users = await self._bundle(request_id, actor, doctor_id=payload.doctor_id)
            previous, digest = await self._operation(actor, key, "propose", request_id, payload)
            if previous:
                return await self._finish_proposal(await self.db.get(Proposal, previous.result_id), row, appointment, [])
            self._current_request(row, appointment)
            if row.version != payload.expected_request_version:
                raise HTTPException(409, "Yêu cầu đã được xử lý. Vui lòng tải lại.")
            if row.received_by_id not in (None, actor[0]):
                raise HTTPException(409, "Yêu cầu đang do lễ tân khác xử lý.")
            await self._unexamined(appointment)
            if payload.doctor_id not in users:
                raise HTTPException(409, "Không tìm thấy bác sĩ phù hợp.")
            if (payload.doctor_id == appointment.doctor_id and
                    as_utc_datetime(payload.scheduled_at) == as_utc_datetime(appointment.scheduled_at)):
                raise HTTPException(422, "Phương án phải thay đổi bác sĩ hoặc giờ khám.")
            await self._lock_schedules(appointment, payload.doctor_id, payload.scheduled_at)
            try:
                await require_eligible_doctor(self.db, payload.doctor_id)
            except HTTPException:
                raise HTTPException(409, "Bác sĩ không còn đủ điều kiện tiếp nhận lịch.") from None
            start = as_slot_datetime(payload.scheduled_at)
            end = start + timedelta(minutes=appointment.duration_minutes)
            candidate = await self.db.scalar(SlotRepository(self.db)._available_slots().where(
                DoctorTimeSlot.doctor_id == payload.doctor_id, DoctorTimeSlot.start_time == start,
                DoctorTimeSlot.end_time == end, DoctorSchedule.start_time <= start.time(),
                DoctorSchedule.end_time >= end.time()))
            if candidate is None or start.date() != end.date():
                raise HTTPException(409, "Bác sĩ không còn đủ khung giờ theo lịch trực.")
            await self._old_slot(appointment)
            await AppointmentRepository(self.db).require_patient_available(appointment.patient_id, start, end,
                                                                           exclude_id=appointment.id)
            await self._end_proposals(row, "superseded")
            await self.db.flush()
            version = (await self.db.scalar(select(func.max(Proposal.version)).where(Proposal.request_id == row.id)) or 0) + 1
            prop = Proposal(id=uuid4(), request_id=row.id, version=version, doctor_id=payload.doctor_id,
                scheduled_at=as_utc_datetime(payload.scheduled_at), duration_minutes=appointment.duration_minutes,
                expires_at=proposal_confirmation_deadline(row.original_scheduled_at, payload.scheduled_at),
                patient_message=payload.patient_message, created_by_id=actor[0], status="awaiting_patient")
            self.db.add(prop)
            row.status, row.received_by_id, row.version = "in_progress", actor[0], row.version + 1
            self._event(row, actor[0], "proposed")
            self._remember(appointment, actor, key, "propose", digest, prop.id)
            notifications = await self._notifications(appointment, appointment.doctor_id, "change_proposed")
            return await self._finish_proposal(prop, row, appointment, notifications, validate=True)
        except Exception as exc:
            await self._rollback(exc)
            raise

    async def _unavailable(self, row, prop, appointment, actor, state, detail):
        prop.status, row.version = state, row.version + 1
        self._event(row, actor[0], "proposal_expired" if state == "expired" else "proposal_unavailable")
        notifications = await self._notifications(appointment, appointment.doctor_id, "change_" + state)
        await self.db.flush()
        await self.db.commit()
        await self._publish(notifications)
        raise HTTPException(409, detail)

    async def withdraw_proposal(self, ident, payload, key, user):
        actor = self._actor(user)
        self._staff(actor)
        try:
            row, prop, appointment, _ = await self._bundle(ident, actor, proposal=True)
            previous, digest = await self._operation(actor, key, "withdraw_proposal", ident, payload)
            if previous:
                return await self._finish_proposal(prop, row, appointment, [])
            self._current_request(row, appointment)
            if row.received_by_id != actor[0] or prop.status != "awaiting_patient" or prop.version != payload.expected_proposal_version:
                raise HTTPException(409, "Phương án đã xử lý hoặc thuộc lễ tân khác.")
            prop.status, row.version = "withdrawn", row.version + 1
            self._event(row, actor[0], "proposal_withdrawn")
            self._remember(appointment, actor, key, "withdraw_proposal", digest, prop.id)
            notifications = await self._notifications(appointment, appointment.doctor_id, "change_withdrawn")
            return await self._finish_proposal(prop, row, appointment, notifications)
        except Exception as exc:
            await self._rollback(exc)
            raise

    async def decide(self, ident, payload, key, user, *, phone=False):
        actor = self._actor(user)
        if phone:
            self._staff(actor)
        elif actor[1] != UserRole.patient:
            raise HTTPException(403, "Chỉ bệnh nhân được phản hồi trực tiếp.")
        try:
            row, prop, appointment, users = await self._bundle(ident, actor, proposal=True)
            action = "phone_decision" if phone else "web_decision"
            previous, digest = await self._operation(actor, key, action, ident, payload)
            if previous:
                return await self._finish_proposal(prop, row, appointment, [])
            self._current_request(row, appointment)
            if prop.status != "awaiting_patient" or prop.version != payload.expected_proposal_version:
                raise HTTPException(409, "Phương án đã được xử lý hoặc thay thế.")
            await self._unexamined(appointment)
            if proposal_now() > self._deadline(row, prop):
                await self._unavailable(row, prop, appointment, actor, "expired", "Đã hết hạn xác nhận phương án.")
            contact = None
            if phone:
                patient = await self.db.scalar(select(Patient).where(Patient.patient_id == appointment.patient_id)
                    .with_for_update(of=Patient).execution_options(populate_existing=True))
                contact = normalize_contact_phone(patient.phone_number) if patient else None
                if not payload.contacted_patient or not contact or contact != normalize_contact_phone(payload.contact_phone):
                    raise HTTPException(422, "Cần xác nhận đã trao đổi đúng số liên hệ hiện có trong hồ sơ bệnh nhân.")
            if payload.choice == "approved":
                patient_user = users.get(appointment.patient_id)
                if patient_user is None or not patient_user.is_active or patient_user.role != UserRole.patient:
                    raise HTTPException(409, "Tài khoản bệnh nhân không còn hoạt động.")
                require_allowed_identity(patient_user)
                await self._apply(row, prop, appointment, actor, users)
                prop.status, row.status = "applied", "resolved"
                event = "applied"
            else:
                prop.status = "rejected"
                event = "patient_rejected"
            row.version += 1
            decision = Decision(proposal_id=prop.id, actor_id=actor[0], patient_id=appointment.patient_id,
                choice=payload.choice, channel="phone" if phone else "web", on_behalf=phone,
                note_internal=payload.note_internal if phone else None, contact_last_four=contact[-4:] if contact else None)
            self.db.add(decision)
            self._event(row, actor[0], event)
            self._remember(appointment, actor, key, action, digest, prop.id)
            notification_action = ("doctor_changed" if prop.status == "applied" and row.original_doctor_id != prop.doctor_id
                                   else "rescheduled" if prop.status == "applied" else "change_rejected")
            notifications = await self._notifications(appointment, row.original_doctor_id, notification_action)
            return await self._finish_proposal(prop, row, appointment, notifications, validate=True)
        except Exception as exc:
            await self._rollback(exc)
            raise

    async def _apply(self, row, prop, appointment, actor, users):
        if prop.duration_minutes != appointment.duration_minutes:
            raise HTTPException(409, "Thời lượng lịch đã thay đổi.")
        await self._lock_schedules(appointment, prop.doctor_id, prop.scheduled_at)
        old_slot = await self._old_slot(appointment)
        start = as_slot_datetime(prop.scheduled_at)
        end = start + timedelta(minutes=prop.duration_minutes)
        if prop.doctor_id not in users:
            await self._unavailable(row, prop, appointment, actor, "unavailable", "Bác sĩ không còn khả dụng.")
        # Savepoint nhả mọi slot mới nếu không còn đủ điều kiện; giữ khóa lịch ở giao dịch ngoài.
        try:
            async with self.db.begin_nested():
                await require_eligible_doctor(self.db, prop.doctor_id)
                await AppointmentRepository(self.db).require_patient_available(appointment.patient_id, start, end,
                                                                               exclude_id=appointment.id)
                new_slot = await SlotRepository(self.db).reserve_for_doctor(prop.scheduled_at, appointment.patient_id,
                    prop.doctor_id, not_before=prop.scheduled_at, exact_end_time=as_utc_datetime(end))
                if new_slot is None:
                    raise HTTPException(409, "Bác sĩ không còn khung giờ phù hợp.")
        except HTTPException as exc:
            await self._unavailable(row, prop, appointment, actor, "unavailable",
                "Phương án không còn khả dụng. Lịch cũ được giữ nguyên; vui lòng liên hệ lễ tân.")
        # Cả slot và tài khoản đã khóa. Kiểm lại sau thời gian chờ khóa trước khi sửa lịch.
        await self._unexamined(appointment)
        if proposal_now() > self._deadline(row, prop):
            raise HTTPException(409, "Đã hết hạn xác nhận phương án. Lịch cũ được giữ nguyên.")
        old_doctor, old_slot_id = appointment.doctor_id, appointment.slot_id
        appointment.doctor_id, appointment.slot_id = prop.doctor_id, new_slot.id
        appointment.scheduled_at = as_utc_datetime(prop.scheduled_at)
        appointment.schedule_revision += 1
        if old_doctor != prop.doctor_id:
            appointment.doctor_change_history = [*(appointment.doctor_change_history or []), dict(
                at=proposal_now().isoformat(), actor_id=str(actor[0]), from_doctor_id=str(old_doctor),
                to_doctor_id=str(prop.doctor_id), from_slot_id=str(old_slot_id), to_slot_id=str(new_slot.id),
                reason="Đã có quyết định bệnh nhân trong phương án " + str(prop.id),
                schedule_revision=appointment.schedule_revision)]
        old_slot.status, old_slot.reserved_by_patient_id, old_slot.reserved_until = SlotStatus.available, None, None
        await self.db.flush()
        await self.db.refresh(appointment)
        await DentAIWebhookService().emit_appointment_updated(appointment, self.db, notification_source="tele")

    async def provider_cancel(self, ident, payload, key, user):
        actor = self._actor(user)
        self._staff(actor)
        try:
            appointment = await self._lock_appointment(ident)
            await self._lock_users(actor, appointment)
            previous, digest = await self._operation(actor, key, "provider_cancel", ident, payload)
            if previous:
                result = ProviderCancelOut(appointment_id=ident, status="cancelled", cancellation_source="provider",
                                           schedule_revision=appointment.schedule_revision)
                await self.db.commit()
                return result
            if appointment.schedule_revision != payload.expected_schedule_revision:
                raise HTTPException(409, "Lịch hẹn đã thay đổi. Vui lòng tải lại.")
            await self._unexamined(appointment)
            await self._lock_schedules(appointment, appointment.doctor_id, appointment.scheduled_at)
            old_slot = await self._old_slot(appointment)
            old_slot.status, old_slot.reserved_by_patient_id, old_slot.reserved_until = SlotStatus.available, None, None
            appointment.status, appointment.cancel_reason = "cancelled", payload.reason
            appointment.cancellation_source, appointment.cancelled_by_id = "provider", actor[0]
            appointment.schedule_revision += 1
            await close_change_requests(self.db, ident, actor[0], resolved=True)
            await self.db.execute(update(MedicalRecord).where(MedicalRecord.appointment_id == ident,
                MedicalRecord.doctor_id.is_(None), MedicalRecord.source == "dentai").values(appointment_id=None))
            await self.db.flush()
            await self.db.refresh(appointment)
            await DentAIWebhookService().emit_appointment_updated(appointment, self.db, notification_source="tele")
            self._remember(appointment, actor, key, "provider_cancel", digest, ident)
            notifications = await self._notifications(appointment, appointment.doctor_id, "cancelled")
            await self.db.flush()
            result = ProviderCancelOut(appointment_id=ident, status="cancelled", cancellation_source="provider",
                                       schedule_revision=appointment.schedule_revision)
            await self.db.commit()
            await self._publish(notifications)
            return result
        except Exception as exc:
            await self._rollback(exc)
            raise
