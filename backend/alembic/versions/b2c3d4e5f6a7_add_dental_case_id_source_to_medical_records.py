"""add_dental_case_id_source_to_medical_records

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-09-18 10:00:00.000000

Thêm 2 cột vào medical_records:
  - dental_case_id (Integer, nullable)  — ID case từ dentAI
  - source (String 50, nullable)        — hệ thống nguồn, vd "dentai"

Composite unique index trên (source, dental_case_id) với partial condition
dental_case_id IS NOT NULL — đảm bảo idempotency khi dentAI push lại.
Dùng composite thay vì unique riêng dental_case_id để an toàn khi
sau này tích hợp nguồn AI thứ 2.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, Sequence[str], None] = 'a1b2c3d4e5f6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Thêm 2 cột — không khai báo unique=True ở đây vì ALTER TABLE ADD COLUMN
    # không emit UNIQUE constraint trên Postgres; constraint thật tạo bằng index bên dưới.
    op.add_column('medical_records', sa.Column('dental_case_id', sa.Integer(), nullable=True))
    op.add_column('medical_records', sa.Column('source', sa.String(50), nullable=True))

    # Composite unique index — partial: chỉ enforce khi dental_case_id IS NOT NULL
    # để tránh false conflict khi có nhiều record không phải từ dentAI.
    op.create_index(
        'uq_medical_records_source_dental_case_id',
        'medical_records',
        ['source', 'dental_case_id'],
        unique=True,
        postgresql_where=sa.text('dental_case_id IS NOT NULL'),
    )


def downgrade() -> None:
    op.drop_index('uq_medical_records_source_dental_case_id', table_name='medical_records')
    op.drop_column('medical_records', 'source')
    op.drop_column('medical_records', 'dental_case_id')
