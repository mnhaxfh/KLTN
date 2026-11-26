import uuid, enum
from sqlalchemy import Column, String, Boolean, DateTime, Enum, Index, text, BigInteger
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from app.db.database import Base

class UserRole(str, enum.Enum):
    patient = "patient"
    doctor = "doctor"
    receptionist = "receptionist"
    admin = "admin"
    super_admin = "super_admin"

class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(Enum(UserRole), nullable=False)
    is_active = Column(Boolean, default=True)
    security_version = Column(BigInteger, nullable=False, default=0, server_default="0")

    # Tích hợp hệ thống ngoài (dentAI)
    external_user_id = Column(String(120), nullable=True, index=True)
    identity_source = Column(String(50), nullable=True, index=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index(
            "uq_users_source_external_user_id",
            "identity_source",
            "external_user_id",
            unique=True,
            postgresql_where=text("external_user_id IS NOT NULL"),
        ),
    )
