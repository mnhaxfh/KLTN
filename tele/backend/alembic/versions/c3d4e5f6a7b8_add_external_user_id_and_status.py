"""add_external_user_id_and_status

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-09-22 16:00:00.000000

Thêm external_user_id, identity_source vào users và bổ sung trạng thái appointmentstatus
để hỗ trợ tích hợp với dentAI theo Hợp đồng 12.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = 'c3d4e5f6a7b8'
down_revision: Union[str, Sequence[str], None] = 'b2c3d4e5f6a7'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Thêm enum values cho appointmentstatus
    op.execute(sa.text("COMMIT"))
    op.execute(sa.text("ALTER TYPE appointmentstatus ADD VALUE IF NOT EXISTS 'rescheduled'"))
    op.execute(sa.text("ALTER TYPE appointmentstatus ADD VALUE IF NOT EXISTS 'no_show'"))
    op.execute(sa.text("BEGIN"))

    # 2. Thêm cột external_user_id và identity_source vào users
    op.add_column('users', sa.Column('external_user_id', sa.String(length=120), nullable=True))
    op.add_column('users', sa.Column('identity_source', sa.String(length=50), nullable=True))

    # 3. Tạo index
    op.create_index(
        'uq_users_source_external_user_id',
        'users',
        ['identity_source', 'external_user_id'],
        unique=True,
        postgresql_where=sa.text('external_user_id IS NOT NULL'),
    )


def downgrade() -> None:
    op.drop_index('uq_users_source_external_user_id', table_name='users')
    op.drop_column('users', 'identity_source')
    op.drop_column('users', 'external_user_id')
