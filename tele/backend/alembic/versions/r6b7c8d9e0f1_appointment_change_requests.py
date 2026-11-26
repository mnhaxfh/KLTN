"""Nền yêu cầu/phương án/quyết định điều chỉnh; không sửa lịch hiện có."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "r6b7c8d9e0f1"
down_revision = "q5a6b7c8d9e0"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("appointment_change_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("appointment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointments.id"), nullable=False),
        sa.Column("requested_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("request_key", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="open"),
        sa.Column("expected_schedule_revision", sa.BigInteger(), nullable=False),
        sa.Column("original_doctor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("doctors.doctor_id"), nullable=False),
        sa.Column("original_scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("original_duration_minutes", sa.Integer(), nullable=False),
        sa.Column("reason_internal", sa.String(1000), nullable=False),
        sa.Column("patient_message", sa.String(500), nullable=True),
        sa.Column("is_urgent", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("received_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("version", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("kind IN ('doctor_change','reschedule','cancel')", name="ck_change_request_kind"),
        sa.CheckConstraint("status IN ('open','in_progress','resolved','rejected','withdrawn','superseded')", name="ck_change_request_status"),
        sa.CheckConstraint("version >= 0 AND expected_schedule_revision >= 0 AND original_duration_minutes > 0", name="ck_change_request_numbers"),
        sa.CheckConstraint("length(trim(reason_internal)) BETWEEN 1 AND 1000", name="ck_change_request_reason"),
        sa.UniqueConstraint("requested_by_id", "request_key", name="uq_change_request_key"))
    op.create_index("uq_change_request_active", "appointment_change_requests", ["appointment_id"], unique=True,
                    postgresql_where=sa.text("status IN ('open','in_progress')"))
    op.create_index("ix_change_request_queue", "appointment_change_requests", ["status", "created_at", "id"])
    op.create_index("ix_change_request_appointment", "appointment_change_requests", ["appointment_id", "created_at", "id"])
    op.create_table("appointment_change_proposals",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("request_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointment_change_requests.id"), nullable=False),
        sa.Column("version", sa.BigInteger(), nullable=False),
        sa.Column("doctor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("doctors.doctor_id"), nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("patient_message", sa.String(500), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="awaiting_patient"),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("request_id", "version", name="uq_change_proposal_version"),
        sa.CheckConstraint("version > 0 AND duration_minutes > 0", name="ck_change_proposal_numbers"),
        sa.CheckConstraint("status IN ('awaiting_patient','applied','rejected','expired','withdrawn','superseded')", name="ck_change_proposal_status"))
    op.create_index("uq_change_proposal_waiting", "appointment_change_proposals", ["request_id"], unique=True,
                    postgresql_where=sa.text("status = 'awaiting_patient'"))
    op.create_index("ix_change_proposal_expiry", "appointment_change_proposals", ["status", "expires_at"])
    op.create_table("appointment_change_decisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("proposal_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointment_change_proposals.id"), nullable=False),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("patient_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("patients.patient_id"), nullable=False),
        sa.Column("choice", sa.String(12), nullable=False),
        sa.Column("channel", sa.String(10), nullable=False),
        sa.Column("on_behalf", sa.Boolean(), nullable=False),
        sa.Column("note_internal", sa.String(1000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("proposal_id", name="uq_change_decision_proposal"),
        sa.CheckConstraint("choice IN ('approved','rejected')", name="ck_change_decision_choice"),
        sa.CheckConstraint("(channel = 'web' AND NOT on_behalf AND actor_id = patient_id) OR "
                           "(channel = 'phone' AND on_behalf AND actor_id <> patient_id)", name="ck_change_decision_channel"))
    op.create_table("appointment_change_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("request_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointment_change_requests.id"), nullable=False),
        sa.Column("version", sa.BigInteger(), nullable=False),
        sa.Column("action", sa.String(20), nullable=False),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("note_internal", sa.String(1000), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("request_id", "version", name="uq_change_event_version"),
        sa.CheckConstraint("version >= 0", name="ck_change_event_version"),
        sa.CheckConstraint("action IN ('created','received','withdrawn','rejected','superseded')", name="ck_change_event_action"))


def downgrade():
    tables = ("appointment_change_events", "appointment_change_decisions",
              "appointment_change_proposals", "appointment_change_requests")
    for name in tables:
        if op.get_bind().scalar(sa.text(f"SELECT EXISTS (SELECT 1 FROM {name})")):
            raise RuntimeError("Đã có dữ liệu điều chỉnh lịch. Giữ schema để bảo toàn quyết định và lịch sử.")
    for name in tables:
        op.drop_table(name)
