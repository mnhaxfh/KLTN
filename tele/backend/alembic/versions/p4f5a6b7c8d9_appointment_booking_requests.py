"""Lưu khóa chống tạo trùng khi bệnh nhân gửi lại yêu cầu đặt lịch."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "p4f5a6b7c8d9"
down_revision = "o3e4f5a6b7c8"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "appointment_booking_requests",
        sa.Column("patient_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("patients.patient_id"), primary_key=True),
        sa.Column("request_key", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("appointment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointments.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM appointment_booking_requests)")):
        raise RuntimeError("Đã có khóa đặt lịch. Giữ schema để không mất khả năng chống tạo trùng khi gửi lại.")
    op.drop_table("appointment_booking_requests")
