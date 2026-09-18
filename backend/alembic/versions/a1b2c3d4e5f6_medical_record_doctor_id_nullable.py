"""medical_record_doctor_id_nullable

Revision ID: a1b2c3d4e5f6
Revises: f3a1b2c4d5e6
Create Date: 2026-09-18 09:00:00.000000

Cho phép doctor_id NULL trong medical_records — cần thiết khi dentAI push
kết quả AI trước khi bệnh nhân được assign bác sĩ.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, Sequence[str], None] = 'f3a1b2c4d5e6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column('medical_records', 'doctor_id', nullable=True)


def downgrade() -> None:
    # Trước khi downgrade cần đảm bảo không còn row nào có doctor_id IS NULL
    op.alter_column('medical_records', 'doctor_id', nullable=False)
