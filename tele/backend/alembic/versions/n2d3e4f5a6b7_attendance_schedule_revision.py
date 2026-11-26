"""Gắn bằng chứng tham gia với từng lần hẹn, giữ nguyên lịch sử các phiên cũ."""
from alembic import op
import sqlalchemy as sa

revision = "n2d3e4f5a6b7"
down_revision = "m1c2d3e4f5a6"
branch_labels = None
depends_on = None


def upgrade():
    # Trạng thái trước khi tính phiên bản thuộc mốc 0; không sửa giờ/trạng thái/log cũ.
    op.add_column("appointments", sa.Column("schedule_revision", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("video_call_logs", sa.Column("schedule_revision", sa.BigInteger(), nullable=False, server_default="0"))


def downgrade():
    conn = op.get_bind()
    if conn.scalar(sa.text("SELECT EXISTS (SELECT 1 FROM appointments WHERE schedule_revision > 0)")):
        raise RuntimeError("Đã có lịch hẹn đổi phiên bản. Giữ schema để không gộp nhầm bằng chứng tham gia của các lần hẹn.")
    op.drop_column("video_call_logs", "schedule_revision")
    op.drop_column("appointments", "schedule_revision")
