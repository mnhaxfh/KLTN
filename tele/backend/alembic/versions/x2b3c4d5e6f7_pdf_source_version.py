"""Bind exported PDFs to a record source version; legacy files remain unverified."""
from alembic import op
import sqlalchemy as sa

revision = "x2b3c4d5e6f7"
down_revision = "w1a2b3c4d5e6"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("medical_records", sa.Column("report_revision", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("medical_records", sa.Column("pdf_source_version", sa.String(100), nullable=True))


def downgrade():
    op.drop_column("medical_records", "pdf_source_version")
    op.drop_column("medical_records", "report_revision")
