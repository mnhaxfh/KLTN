"""Capture immutable call participants; retire unverifiable legacy sessions.

Revision ID: h6d7e8f9a0b1
Revises: g5c6d7e8f9a0
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "h6d7e8f9a0b1"
down_revision = "g5c6d7e8f9a0"
branch_labels = None
depends_on = None


def upgrade():
    for name in ("doctor_user_id", "patient_user_id"):
        op.add_column("video_call_logs", sa.Column(name, postgresql.UUID(as_uuid=True), nullable=True))
        op.create_foreign_key(f"fk_video_call_logs_{name}", "video_call_logs", "users", [name], ["id"])
        op.create_index(f"ix_video_call_logs_{name}", "video_call_logs", [name])
    # The appointment may already have a different doctor. Backfilling from it
    # would falsely identify the participants of an existing room. Leave these
    # IDs unknown and persist revocation for the monitor to complete/retry.
    op.execute(sa.text("""
        UPDATE video_call_logs
        SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
            end_reason = COALESCE(end_reason, 'participant_snapshot_missing')
        WHERE ended_at IS NULL
    """))


def downgrade():
    for name in ("patient_user_id", "doctor_user_id"):
        op.drop_index(f"ix_video_call_logs_{name}", table_name="video_call_logs")
        op.drop_constraint(f"fk_video_call_logs_{name}", "video_call_logs", type_="foreignkey")
        op.drop_column("video_call_logs", name)
    # Keep revocation markers; a schema rollback must not revive old rooms.
