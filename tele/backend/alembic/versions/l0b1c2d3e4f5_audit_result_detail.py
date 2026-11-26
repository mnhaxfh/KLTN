"""Lưu kết quả nghiệp vụ đã kiểm tra thay vì chỉ suy ra từ HTTP."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "l0b1c2d3e4f5"
down_revision = "k9a0b1c2d3e4"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("system_audit_logs", sa.Column("result_detail", postgresql.JSONB(), nullable=False,
                                               server_default=sa.text("'{}'::jsonb")))


def downgrade():
    op.drop_column("system_audit_logs", "result_detail")
