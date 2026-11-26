"""Lưu webhook LiveKit và giữ trạng thái chưa xác minh cho token bệnh nhân."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "o3e4f5a6b7c8"
down_revision = "n2d3e4f5a6b7"
branch_labels = None
depends_on = None


def upgrade():
    # NULL cho phiên cũ: không suy diễn rằng chưa từng cấp token bệnh nhân.
    op.add_column("video_call_logs", sa.Column("patient_token_issued", sa.Boolean(), nullable=True))
    op.create_table("livekit_events",
        sa.Column("event_id", sa.String(128), primary_key=True),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("call_log_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("video_call_logs.id"), nullable=False),
        sa.Column("participant_identity", sa.String(255), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_livekit_events_call_log_id", "livekit_events", ["call_log_id"])


def downgrade():
    conn = op.get_bind()
    if conn.scalar(sa.text("SELECT EXISTS (SELECT 1 FROM livekit_events) OR EXISTS "
                           "(SELECT 1 FROM video_call_logs WHERE patient_token_issued IS TRUE)")):
        raise RuntimeError("Đã có webhook hoặc token bệnh nhân. Giữ schema để bảo toàn bằng chứng và trạng thái chưa xác minh.")
    op.drop_index("ix_livekit_events_call_log_id", table_name="livekit_events")
    op.drop_table("livekit_events")
    op.drop_column("video_call_logs", "patient_token_issued")
