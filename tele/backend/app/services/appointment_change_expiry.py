"""Thu hồi hiệu lực phương án quá hạn, không đổi lịch hoặc giải phóng slot."""
import asyncio
import logging
from datetime import timedelta
from pathlib import Path

from sqlalchemy import case, func, or_, select

from app.db.database import AsyncSessionLocal
from app.models.appointment import Appointment
from app.models.appointment_change import AppointmentChangeProposal as Proposal, AppointmentChangeRequest as ChangeRequest
from app.services.appointment_change_proposal import AppointmentChangeProposalService

logger = logging.getLogger(__name__)
HEARTBEAT = Path("/tmp/tele-change-expiry-heartbeat")


async def expire_one(proposal_id, appointment_id, factory=AsyncSessionLocal):
    async with factory() as db:
        # Cùng thứ tự khóa với API: lịch → yêu cầu → phương án. Bỏ qua lịch
        # đang xử lý để không đợi một giao dịch khác và kéo dài cả lượt quét.
        appointment = await db.scalar(select(Appointment).where(Appointment.id == appointment_id)
            .with_for_update(skip_locked=True).execution_options(populate_existing=True))
        if appointment is None:
            return False
        request_id = await db.scalar(select(Proposal.request_id).where(Proposal.id == proposal_id))
        row = await db.scalar(select(ChangeRequest).where(ChangeRequest.id == request_id)
            .with_for_update().execution_options(populate_existing=True))
        prop = await db.scalar(select(Proposal).where(Proposal.id == proposal_id)
            .with_for_update().execution_options(populate_existing=True))
        if row is None or prop is None or prop.status != "awaiting_patient":
            return False
        service = AppointmentChangeProposalService(db)
        current = row.status in ("open", "in_progress") and service._current(row, appointment)
        # Dùng đồng hồ DB SAU khi đã lấy khóa; đúng mốc hạn vẫn cho xác nhận.
        now = await db.scalar(select(func.clock_timestamp()))
        if current and now <= service._deadline(row, prop):
            return False
        prop.status = "expired" if current else "superseded"
        row.version += 1
        if not current and row.status in ("open", "in_progress"):
            row.status = "superseded"
        service._event(row, None, "proposal_expired" if current else "superseded")
        notifications = await service._notifications(appointment, row.original_doctor_id,
            "change_expired" if current else "change_superseded")
        await db.flush()
        await db.commit()
        await service._publish(notifications)
        return True


async def expire_batch(factory=AsyncSessionLocal, limit=100):
    if not 1 <= limit <= 100:
        raise ValueError("Số phương án mỗi lượt phải từ 1 đến 100.")
    margin = case((ChangeRequest.original_scheduled_at == Proposal.scheduled_at, timedelta(minutes=30)),
                  else_=timedelta(minutes=60))
    # Tính lại hạn để cả dữ liệu cũ có expires_at sai dài hơn cũng được quét.
    deadline = func.least(Proposal.expires_at, ChangeRequest.original_scheduled_at - margin,
                          Proposal.scheduled_at - margin)
    async with factory() as db:
        due = (await db.execute(select(Proposal.id, ChangeRequest.appointment_id).join(ChangeRequest,
            ChangeRequest.id == Proposal.request_id).where(Proposal.status == "awaiting_patient",
            or_(deadline < func.clock_timestamp(), ChangeRequest.status.notin_(("open", "in_progress"))))
            .order_by(Proposal.expires_at, Proposal.id).limit(limit))).all()
    count = 0
    for proposal_id, appointment_id in due:
        try:
            count += int(await expire_one(proposal_id, appointment_id, factory))
        except Exception as exc:
            # Một bản lỗi không chặn các lịch khác; không in SQL/params chứa dữ liệu riêng.
            logger.error("Chưa xử lý hết hạn phương án; loại lỗi=%s", type(exc).__name__)
    return count


async def run_expiry(stopping):
    while not stopping.is_set():
        try:
            await expire_batch()
            HEARTBEAT.touch()
        except Exception as exc:
            logger.error("Lượt quét hết hạn chưa hoàn tất; loại lỗi=%s", type(exc).__name__)
        try:
            await asyncio.wait_for(stopping.wait(), timeout=5)
        except asyncio.TimeoutError:
            pass
