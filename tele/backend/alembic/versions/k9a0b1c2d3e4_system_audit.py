"""Bổ sung lịch sử nghiệp vụ Tele; không thay đổi nhật ký quản trị cũ."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "k9a0b1c2d3e4"
down_revision = "j8f9a0b1c2d3"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "system_audit_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True)),
        sa.Column("actor_label", sa.String(255), nullable=False),
        sa.Column("external_user_id", sa.String(120)),
        sa.Column("category", sa.String(16), nullable=False),
        sa.Column("action", sa.String(100), nullable=False),
        sa.Column("target_id", sa.String(120)),
        sa.Column("method", sa.String(10), nullable=False),
        sa.Column("route", sa.String(200), nullable=False),
        sa.Column("status_code", sa.Integer()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_system_audit_created", "system_audit_logs", ["created_at", "id"])
    op.create_index("ix_system_audit_action_created", "system_audit_logs", ["action", "created_at"])


def downgrade():
    op.drop_table("system_audit_logs")
