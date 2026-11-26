"""Hộp thư bền vững cùng giao dịch; WebSocket chỉ báo để tải lại dữ liệu."""
import logging
from uuid import uuid4, uuid5

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.access_policy import local_auth_allowed
from app.models.notification import Notification
from app.models.user import User, UserRole
from app.repositories.device_token_repository import DeviceTokenRepository
from app.repositories.notification_repository import NotificationRepository
from app.services.notification_service import NotificationService

logger = logging.getLogger(__name__)
MESSAGES = {
    "change_requested": "Có đề nghị điều chỉnh lịch khám. Lịch chính thức chưa thay đổi.",
    "change_received": "Lễ tân đã tiếp nhận đề nghị điều chỉnh lịch khám.",
    "change_request_rejected": "Đề nghị điều chỉnh đã kết thúc. Lịch chính thức được giữ nguyên.",
    "change_request_withdrawn": "Đề nghị điều chỉnh đã được rút. Lịch chính thức được giữ nguyên.",
    "change_superseded": "Đề nghị cũ không còn phù hợp với lịch chính thức.",
    "change_proposed": "Có phương án mới cần bệnh nhân phản hồi. Lịch chính thức chưa thay đổi.",
    "change_withdrawn": "Lễ tân đã thu hồi phương án. Lịch chính thức được giữ nguyên.",
    "change_rejected": "Bệnh nhân đã từ chối phương án. Lịch chính thức được giữ nguyên.",
    "change_expired": "Phương án đã hết hạn xác nhận. Lịch chính thức được giữ nguyên.",
    "change_unavailable": "Phương án không còn khả dụng. Lịch chính thức được giữ nguyên.",
    "doctor_changed": "Đã xác nhận thay đổi bác sĩ phụ trách lịch khám.",
    "rescheduled": "Đã xác nhận thay đổi thời gian lịch khám.",
    "cancelled": "Lịch khám đã được hủy. Vui lòng mở chi tiết để xem kết quả.",
}


async def stage_notifications(db, appointment, old_doctor_id, action, *, event=None):
    """Không commit ở đây. Không sao chép lý do nội bộ hoặc ghi chú điện thoại."""
    conditions = [User.role == UserRole.receptionist, User.is_active.is_(True)]
    if not local_auth_allowed():
        conditions.extend([User.identity_source == "dentai", User.external_user_id.is_not(None),
                           func.length(func.trim(User.external_user_id)) > 0])
    recipients = {appointment.patient_id, old_doctor_id, appointment.doctor_id,
                  *(await db.scalars(select(User.id).where(*conditions))).all()}
    event_id = event.id if event is not None else uuid4()
    data = dict(appointment_id=str(appointment.id), action=action, event_id=str(event_id),
                status=getattr(appointment.status, "value", appointment.status),
                schedule_revision=appointment.schedule_revision)
    if event is not None:
        data.update(change_request_id=str(event.request_id), request_version=event.version)
    rows = [Notification(id=uuid5(event_id, str(uid)), user_id=uid,
                title="Điều chỉnh lịch khám", content=MESSAGES[action], type="APPOINTMENT", data=data)
            for uid in sorted(recipients, key=str)]
    db.add_all(rows)
    return rows


async def publish_notifications(db, notifications):
    sessions = async_sessionmaker(bind=db.bind, expire_on_commit=False)
    for notification in notifications:
        try:
            async with sessions() as publisher:
                await NotificationService(NotificationRepository(publisher), DeviceTokenRepository(publisher)).publish(notification)
        except Exception:
            logger.warning("Đã lưu thông báo điều chỉnh; chưa phát được trực tiếp, hộp thư vẫn tải lại được.")
