"""Lưu cách ghi họ tên từ dentAI để xác minh phiếu tư vấn A4 v1."""
from alembic import op
import sqlalchemy as sa

revision = "a5d6e7f8a9b0"
down_revision = "z4c5d6e7f8a9"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("patients", sa.Column("dentai_legacy_report_name", sa.String(255), nullable=True))


def downgrade():
    op.drop_column("patients", "dentai_legacy_report_name")
