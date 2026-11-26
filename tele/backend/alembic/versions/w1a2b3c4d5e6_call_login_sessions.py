"""Liên kết phiên trình duyệt của từng người tham gia cuộc gọi.

Revision ID: w1a2b3c4d5e6
Revises: v0f1a2b3c4d5
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "w1a2b3c4d5e6"
down_revision = "v0f1a2b3c4d5"
branch_labels = None
depends_on = None


def upgrade():
    for name in ("doctor_login_session_id", "patient_login_session_id"):
        op.add_column("video_call_logs", sa.Column(name, postgresql.UUID(as_uuid=True), nullable=True))
        op.create_index("ix_video_call_logs_" + name, "video_call_logs", [name])
    # Không suy luận phiên từ user/lịch hẹn. Cờ chưa bật nên không phá phòng cũ.


def downgrade():
    for name in ("patient_login_session_id", "doctor_login_session_id"):
        op.drop_index("ix_video_call_logs_" + name, table_name="video_call_logs")
        op.drop_column("video_call_logs", name)
