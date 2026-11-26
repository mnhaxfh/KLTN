"""Normalize appointments created from local Vietnam time slots.

Revision ID: f4b5c6d7e8f9
Revises: c3d4e5f6a7b8

This project has an existing migration branch for schedule slots; the running
schema already contains those tables while its recorded Alembic head is c3d4e5f6a7b8.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f4b5c6d7e8f9"
down_revision: Union[str, Sequence[str], None] = "c3d4e5f6a7b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Before the fix, a naive slot value (08:00) was written to timestamptz
    # as 08:00 UTC. Only rewrite rows matching that exact broken mapping;
    # already-correct rows (08:00 local = 01:00 UTC) remain untouched.
    op.execute(sa.text("""
        UPDATE appointments AS a
        SET scheduled_at = s.start_time AT TIME ZONE 'Asia/Ho_Chi_Minh'
        FROM doctor_time_slots AS s
        WHERE a.slot_id = s.id
          AND a.scheduled_at = s.start_time AT TIME ZONE 'UTC'
          AND a.scheduled_at <> s.start_time AT TIME ZONE 'Asia/Ho_Chi_Minh'
    """))


def downgrade() -> None:
    # Restore only rows matching the normalized local-time representation.
    op.execute(sa.text("""
        UPDATE appointments AS a
        SET scheduled_at = s.start_time AT TIME ZONE 'UTC'
        FROM doctor_time_slots AS s
        WHERE a.slot_id = s.id
          AND a.scheduled_at = s.start_time AT TIME ZONE 'Asia/Ho_Chi_Minh'
    """))
