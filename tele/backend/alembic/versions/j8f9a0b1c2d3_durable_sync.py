"""Durable appointment/consultation synchronization."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
revision = "j8f9a0b1c2d3"
down_revision = "i7e8f9a0b1c2"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("appointments", sa.Column("sync_sequence", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("appointments", sa.Column("sync_context", postgresql.JSONB()))
    op.add_column("medical_records", sa.Column("consultation_completed_at", sa.DateTime(timezone=True)))
    op.add_column("medical_records", sa.Column("consultation_updated_at", sa.DateTime(timezone=True)))
    op.create_table("webhook_outbox",
        sa.Column("event_id", sa.String(120), primary_key=True),
        sa.Column("event_type", sa.String(50), nullable=False),
        sa.Column("appointment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointments.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("sequence", sa.BigInteger(), nullable=False),
        sa.Column("raw_body", sa.Text(), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("repair_mode", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("lease_token", postgresql.UUID(as_uuid=True)),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
        sa.Column("last_http_status", sa.Integer()),
        sa.Column("error_code", sa.String(80)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("delivered_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("appointment_id", "sequence", name="uq_webhook_appointment_sequence"))
    op.create_index("ix_webhook_due", "webhook_outbox", ["status", "next_attempt_at"])
    op.create_table("sync_checkpoints",
        sa.Column("name", sa.String(80), primary_key=True),
        sa.Column("cursor", postgresql.UUID(as_uuid=True)),
        sa.Column("scanned", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("differences", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("unresolved", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))


def downgrade():
    op.drop_table("sync_checkpoints")
    op.drop_table("webhook_outbox")
    op.drop_column("medical_records", "consultation_updated_at")
    op.drop_column("medical_records", "consultation_completed_at")
    op.drop_column("appointments", "sync_sequence")
    op.drop_column("appointments", "sync_context")
