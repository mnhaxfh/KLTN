"""ĐC-06: hết hạn tự động có tác nhân hệ thống, giữ nguyên nhật ký cũ."""
from alembic import op
import sqlalchemy as sa

revision = "t8d9e0f1a2b3"
down_revision = "s7c8d9e0f1a2"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("appointment_change_events", "actor_id", nullable=True)
    op.create_check_constraint("ck_change_event_system_actor", "appointment_change_events",
        "actor_id IS NOT NULL OR action IN ('proposal_expired','superseded')")


def downgrade():
    if op.get_bind().execute(sa.text("SELECT EXISTS (SELECT 1 FROM appointment_change_events WHERE actor_id IS NULL)")).scalar():
        raise RuntimeError("Đã có nhật ký tự động ĐC-06; cần lưu trữ/đối soát trước khi hạ migration.")
    op.drop_constraint("ck_change_event_system_actor", "appointment_change_events", type_="check")
    op.alter_column("appointment_change_events", "actor_id", nullable=False)
