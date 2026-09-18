"""sprint10_receptionist_schedule_slots

Revision ID: f3a1b2c4d5e6
Revises: d9be9f1bca50
Create Date: 2026-09-13 10:00:00.000000

Thay đổi:
  1. ALTER TYPE userrole ADD VALUE 'receptionist'
  2. CREATE TABLE receptionists
  3. CREATE TABLE doctor_schedules
  4. CREATE TABLE doctor_time_slots (enum slotstatus)
  5. ALTER TABLE appointments ADD COLUMN slot_id (FK → doctor_time_slots)
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = 'f3a1b2c4d5e6'
down_revision: Union[str, Sequence[str], None] = 'ac57048bb7f0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Thêm giá trị 'receptionist' vào enum userrole
    # ALTER TYPE ADD VALUE yêu cầu chạy ngoài transaction block trong PostgreSQL.
    # Dùng COMMIT trước để kết thúc transaction hiện tại, sau đó ALTER TYPE,
    # rồi BEGIN lại để các DDL phía sau vẫn có transaction.
    op.execute(sa.text("COMMIT"))
    op.execute(sa.text("ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'receptionist'"))
    op.execute(sa.text("BEGIN"))

    # 2. Bảng receptionists
    op.create_table(
        'receptionists',
        sa.Column('receptionist_id', sa.UUID(), nullable=False),
        sa.Column('full_name', sa.String(length=255), nullable=False),
        sa.Column('phone_number', sa.String(length=20), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.ForeignKeyConstraint(['receptionist_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('receptionist_id'),
    )

    # 3. Bảng doctor_schedules
    op.create_table(
        'doctor_schedules',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('doctor_id', sa.UUID(), nullable=False),
        sa.Column('work_date', sa.Date(), nullable=False),
        sa.Column('start_time', sa.Time(), nullable=False),
        sa.Column('end_time', sa.Time(), nullable=False),
        sa.Column('slot_duration_minutes', sa.Integer(), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.text('true')),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.ForeignKeyConstraint(['doctor_id'], ['doctors.doctor_id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('doctor_id', 'work_date', name='uq_doctor_workdate'),
    )
    op.create_index('ix_doctor_schedules_doctor_id', 'doctor_schedules', ['doctor_id'])
    op.create_index('ix_doctor_schedules_work_date', 'doctor_schedules', ['work_date'])

    # 4. Enum slotstatus + bảng doctor_time_slots
    # Dùng DO block để tạo enum chỉ khi chưa tồn tại (PostgreSQL không có CREATE TYPE IF NOT EXISTS)
    op.execute("""
        DO $$ BEGIN
            CREATE TYPE slotstatus AS ENUM ('AVAILABLE', 'RESERVED', 'BOOKED', 'BLOCKED');
        EXCEPTION
            WHEN duplicate_object THEN NULL;
        END $$;
    """)

    op.create_table(
        'doctor_time_slots',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('schedule_id', sa.UUID(), nullable=False),
        sa.Column('doctor_id', sa.UUID(), nullable=False),
        sa.Column('start_time', sa.DateTime(), nullable=False),
        sa.Column('end_time', sa.DateTime(), nullable=False),
        sa.Column(
            'status',
            postgresql.ENUM('AVAILABLE', 'RESERVED', 'BOOKED', 'BLOCKED',
                            name='slotstatus', create_type=False),
            nullable=False,
            server_default='AVAILABLE',
        ),
        sa.Column('reserved_until', sa.DateTime(), nullable=True),
        sa.Column('reserved_by_patient_id', sa.UUID(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True),
                  server_default=sa.text('now()'), nullable=True),
        sa.ForeignKeyConstraint(['doctor_id'], ['doctors.doctor_id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['reserved_by_patient_id'], ['patients.patient_id']),
        sa.ForeignKeyConstraint(['schedule_id'], ['doctor_schedules.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('doctor_id', 'start_time', name='uq_doctor_slot_time'),
    )
    op.create_index('ix_doctor_time_slots_doctor_id', 'doctor_time_slots', ['doctor_id'])
    op.create_index('ix_doctor_time_slots_start_time', 'doctor_time_slots', ['start_time'])
    op.create_index('ix_doctor_time_slots_status', 'doctor_time_slots', ['status'])

    # 5. Thêm cột slot_id vào appointments
    op.add_column(
        'appointments',
        sa.Column('slot_id', sa.UUID(), nullable=True),
    )
    op.create_foreign_key(
        'fk_appointments_slot_id',
        'appointments', 'doctor_time_slots',
        ['slot_id'], ['id'],
        ondelete='SET NULL',
    )
    op.create_index('ix_appointments_slot_id', 'appointments', ['slot_id'])


def downgrade() -> None:
    # Đảo ngược theo thứ tự ngược lại
    op.drop_index('ix_appointments_slot_id', table_name='appointments')
    op.drop_constraint('fk_appointments_slot_id', 'appointments', type_='foreignkey')
    op.drop_column('appointments', 'slot_id')

    op.drop_index('ix_doctor_time_slots_status', table_name='doctor_time_slots')
    op.drop_index('ix_doctor_time_slots_start_time', table_name='doctor_time_slots')
    op.drop_index('ix_doctor_time_slots_doctor_id', table_name='doctor_time_slots')
    op.drop_table('doctor_time_slots')
    sa.Enum(name='slotstatus').drop(op.get_bind(), checkfirst=True)

    op.drop_index('ix_doctor_schedules_work_date', table_name='doctor_schedules')
    op.drop_index('ix_doctor_schedules_doctor_id', table_name='doctor_schedules')
    op.drop_table('doctor_schedules')

    op.drop_table('receptionists')

    # PostgreSQL không hỗ trợ DROP VALUE từ enum — cần recreate nếu thực sự cần rollback
    # op.execute("ALTER TYPE userrole DROP VALUE 'receptionist'")  -- không supported
