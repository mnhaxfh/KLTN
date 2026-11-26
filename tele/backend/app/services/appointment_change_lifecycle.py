"""Vô hiệu hóa phương án trong cùng giao dịch thay đổi lịch chính thức."""
from sqlalchemy import select, update
from app.models.appointment_change import AppointmentChangeRequest as ChangeRequest
from app.models.appointment_change import AppointmentChangeProposal as Proposal, AppointmentChangeEvent as Event


async def close_change_requests(db, appointment_id, actor_id, *, resolved=False):
    # Bên gọi bắt buộc đã khóa Appointment, cùng thứ tự với dịch vụ xác nhận.
    rows = (await db.scalars(select(ChangeRequest).where(
        ChangeRequest.appointment_id == appointment_id,
        ChangeRequest.status.in_(("open", "in_progress")),
    ).order_by(ChangeRequest.id).with_for_update())).all()
    for row in rows:
        row.status = "resolved" if resolved else "superseded"
        row.version += 1
        db.add(Event(request_id=row.id, version=row.version, actor_id=actor_id,
                     action="provider_cancelled" if resolved else "superseded"))
        await db.execute(update(Proposal).where(Proposal.request_id == row.id,
            Proposal.status == "awaiting_patient").values(status="superseded"))
