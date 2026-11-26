"""Lưu metadata khoảng audio bị bỏ do quá tải, không lưu âm thanh.

Revision ID: y3c4d5e6f7a8
Revises: w1a2b3c4d5e6
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "y3c4d5e6f7a8"
down_revision = "w1a2b3c4d5e6"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("transcript_gaps",
        sa.Column("event_id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("call_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("video_call_logs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("worker_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("publication_id", sa.String(128), nullable=False),
        sa.Column("speaker", sa.String(16), nullable=False),
        sa.Column("version", sa.BigInteger(), nullable=False),
        sa.Column("start_ts", sa.Float(), nullable=False),
        sa.Column("end_ts", sa.Float(), nullable=False),
        sa.Column("dropped_duration_ms", sa.BigInteger(), nullable=False),
        sa.Column("dropped_frames", sa.BigInteger(), nullable=False),
        sa.Column("gap_count", sa.Integer(), nullable=False),
        sa.Column("recovered", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_index("ix_transcript_gaps_call_id", "transcript_gaps", ["call_id"])


def downgrade():
    op.drop_table("transcript_gaps")
