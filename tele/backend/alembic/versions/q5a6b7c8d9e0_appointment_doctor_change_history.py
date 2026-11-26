"""Lưu lịch sử đổi bác sĩ nội bộ trên cùng lịch hẹn."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "q5a6b7c8d9e0"
down_revision = "p4f5a6b7c8d9"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("appointments", sa.Column(
        "doctor_change_history", postgresql.JSONB(), nullable=False,
        server_default=sa.text("'[]'::jsonb"),
    ))


def downgrade():
    if op.get_bind().scalar(sa.text(
        "SELECT EXISTS (SELECT 1 FROM appointments WHERE doctor_change_history <> '[]'::jsonb)"
    )):
        raise RuntimeError("Đã có lịch sử đổi bác sĩ. Giữ schema để không mất nhật ký nghiệp vụ.")
    op.drop_column("appointments", "doctor_change_history")
