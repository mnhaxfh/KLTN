"""Phiên bản số liên hệ dentAI, không thay đổi phiên bảo mật tài khoản."""
from alembic import op
import sqlalchemy as sa

revision = "u9e0f1a2b3c4"
down_revision = "t8d9e0f1a2b3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("patients", sa.Column("dentai_phone_version", sa.BigInteger(), nullable=True))
    op.create_check_constraint("ck_patient_dentai_phone_version", "patients",
                               "dentai_phone_version IS NULL OR dentai_phone_version > 0")


def downgrade():
    op.drop_constraint("ck_patient_dentai_phone_version", "patients", type_="check")
    op.drop_column("patients", "dentai_phone_version")
