"""ĐC-02: biên nhận điện thoại, khóa gửi lặp và nguồn hủy."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "s7c8d9e0f1a2"
down_revision = "r6b7c8d9e0f1"
branch_labels = None
depends_on = None
OLD_ACTIONS = "'created','received','withdrawn','rejected','superseded'"
NEW_ACTIONS = OLD_ACTIONS + ",'proposed','proposal_withdrawn','proposal_expired','proposal_unavailable','patient_rejected','applied','provider_cancelled'"
OLD_STATES = "'awaiting_patient','applied','rejected','expired','withdrawn','superseded'"


def upgrade():
    op.add_column("appointments", sa.Column("cancellation_source", sa.String(12), nullable=True))
    op.add_column("appointments", sa.Column("cancelled_by_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("fk_appointments_cancelled_by", "appointments", "users", ["cancelled_by_id"], ["id"])
    op.add_column("appointment_change_decisions", sa.Column("contact_last_four", sa.String(4), nullable=True))
    op.drop_constraint("ck_change_proposal_status", "appointment_change_proposals", type_="check")
    op.create_check_constraint("ck_change_proposal_status", "appointment_change_proposals",
                               "status IN (" + OLD_STATES + ",'unavailable')")
    op.drop_constraint("ck_change_event_action", "appointment_change_events", type_="check")
    op.create_check_constraint("ck_change_event_action", "appointment_change_events", "action IN (" + NEW_ACTIONS + ")")
    op.create_table("appointment_change_operations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("appointment_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("appointments.id"), nullable=False),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("request_key", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("operation", sa.String(30), nullable=False),
        sa.Column("result_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("actor_id", "request_key", name="uq_change_operation_key"))


def downgrade():
    used = op.get_bind().execute(sa.text("""SELECT
        EXISTS(SELECT 1 FROM appointment_change_operations) OR
        EXISTS(SELECT 1 FROM appointments WHERE cancellation_source IS NOT NULL OR cancelled_by_id IS NOT NULL) OR
        EXISTS(SELECT 1 FROM appointment_change_decisions WHERE contact_last_four IS NOT NULL) OR
        EXISTS(SELECT 1 FROM appointment_change_proposals WHERE status = 'unavailable') OR
        EXISTS(SELECT 1 FROM appointment_change_events WHERE action NOT IN (""" + OLD_ACTIONS + "))")).scalar()
    if used:
        raise RuntimeError("Đã có dữ liệu ĐC-02; cần lưu trữ/đối soát trước khi hạ migration.")
    op.drop_table("appointment_change_operations")
    op.drop_constraint("ck_change_event_action", "appointment_change_events", type_="check")
    op.create_check_constraint("ck_change_event_action", "appointment_change_events", "action IN (" + OLD_ACTIONS + ")")
    op.drop_constraint("ck_change_proposal_status", "appointment_change_proposals", type_="check")
    op.create_check_constraint("ck_change_proposal_status", "appointment_change_proposals", "status IN (" + OLD_STATES + ")")
    op.drop_column("appointment_change_decisions", "contact_last_four")
    op.drop_constraint("fk_appointments_cancelled_by", "appointments", type_="foreignkey")
    op.drop_column("appointments", "cancelled_by_id")
    op.drop_column("appointments", "cancellation_source")
