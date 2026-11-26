"""add_pdf_url_to_medical_records

Revision ID: c4d5e6f7a8b9
Revises: f4b5c6d7e8f9
Create Date: 2026-09-19 10:00:00.000000

Thêm cột pdf_url vào bảng medical_records để lưu đường dẫn file PDF A4.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'c4d5e6f7a8b9'
down_revision: Union[str, Sequence[str], None] = 'f4b5c6d7e8f9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('medical_records', sa.Column('pdf_url', sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column('medical_records', 'pdf_url')
