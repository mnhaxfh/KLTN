from sqlalchemy import BigInteger, Boolean, Column, DateTime, String
from app.db.database import Base


class DentAIAccountState(Base):
    __tablename__ = "dentai_account_states"
    external_user_id = Column(String(120), primary_key=True)
    version = Column(BigInteger, nullable=False)
    active = Column(Boolean, nullable=False)
    role = Column(String(30), nullable=False)
    enforcement_status = Column(String(20), nullable=False, default="pending")
    # Revocation must finish even if an unlock arrives before LiveKit recovers.
    revoke_before_version = Column(BigInteger, nullable=False, default=0)
    updated_at = Column(DateTime(timezone=True), nullable=False)
