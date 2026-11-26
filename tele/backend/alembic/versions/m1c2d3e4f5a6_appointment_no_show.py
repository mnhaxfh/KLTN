"""Lịch sử vắng mặt và bằng chứng bệnh nhân đã vào phòng gọi."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "m1c2d3e4f5a6"
down_revision = "l0b1c2d3e4f5"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("appointments", sa.Column("no_show_history", postgresql.JSONB(), nullable=False,
                                          server_default=sa.text("'[]'::jsonb")))
    op.add_column("video_call_logs", sa.Column("patient_joined_at", sa.DateTime(timezone=True), nullable=True))


def downgrade():
    # Không bỏ lịch sử nghiệp vụ đã phát sinh khi quay lui schema.
    conn = op.get_bind()
    if conn.scalar(sa.text("SELECT EXISTS (SELECT 1 FROM appointments WHERE no_show_history <> '[]'::jsonb)")):
        raise RuntimeError("Đã có lịch sử vắng mặt. Cần sao lưu và đối soát trước khi quay lui.")
    op.drop_column("video_call_logs", "patient_joined_at")
    op.drop_column("appointments", "no_show_history")
