"""Persist account revocation and versioned call sessions."""
from alembic import op
import sqlalchemy as sa

revision = "g5c6d7e8f9a0"
down_revision = "f4b5c6d7e8f9"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("security_version", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("video_call_logs", sa.Column("doctor_security_version", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("video_call_logs", sa.Column("patient_security_version", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("video_call_logs", sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("video_call_logs", sa.Column("end_reason", sa.String(40), nullable=True))
    op.create_table("dentai_account_states",
        sa.Column("external_user_id", sa.String(120), primary_key=True),
        sa.Column("version", sa.BigInteger(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("role", sa.String(30), nullable=False),
        sa.Column("enforcement_status", sa.String(20), nullable=False),
        sa.Column("revoke_before_version", sa.BigInteger(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.drop_table("dentai_account_states")
    for column in ("end_reason", "revoked_at", "patient_security_version", "doctor_security_version"):
        op.drop_column("video_call_logs", column)
    op.drop_column("users", "security_version")
