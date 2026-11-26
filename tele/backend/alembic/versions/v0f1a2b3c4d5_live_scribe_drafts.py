"""Add live drafts after upstream migrations and reconcile the legacy p4 collision.

Local LiveScribe and upstream booking originally shared p4f5a6b7c8d9.
Keep upstream's revision canonical and preserve already-created local drafts.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "v0f1a2b3c4d5"
down_revision = "u9e0f1a2b3c4"
branch_labels = None
depends_on = None


def upgrade():
    if not op.get_context().as_sql:
        inspector = sa.inspect(op.get_bind())
        # A local DB stamped at the old scribe p4 skipped upstream booking DDL.
        if not inspector.has_table("appointment_booking_requests"):
            op.create_table(
                "appointment_booking_requests",
                sa.Column("patient_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("patients.patient_id"), primary_key=True),
                sa.Column("request_key", postgresql.UUID(as_uuid=True), primary_key=True),
                sa.Column("payload_hash", sa.String(64), nullable=False),
                sa.Column("appointment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointments.id"), nullable=True),
                sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            )
        if inspector.has_table("live_scribe_drafts"):
            return
    op.create_table(
        "live_scribe_drafts",
        sa.Column("room_name", sa.String(255), primary_key=True),
        sa.Column("appointment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("session_started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("version", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        sa.Column("locked_fields", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("processed_cursor", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("status", sa.String(32), nullable=False, server_default="listening"),
        sa.Column("model", sa.String(255), nullable=False),
        sa.Column("prompt_version", sa.String(100), nullable=False),
        sa.Column("final", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("version >= 0", name="ck_live_scribe_version"),
        sa.CheckConstraint("status IN ('listening','thinking','waiting_quota','waiting_provider','error')", name="ck_live_scribe_status"),
    )
    op.create_index("ix_live_scribe_drafts_appointment_id", "live_scribe_drafts", ["appointment_id"])


def downgrade():
    op.drop_index("ix_live_scribe_drafts_appointment_id", table_name="live_scribe_drafts")
    op.drop_table("live_scribe_drafts")
