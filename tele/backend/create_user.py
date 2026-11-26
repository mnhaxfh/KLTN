"""
Script tạo tài khoản admin / receptionist nhanh.

Chạy từ thư mục backend:
    python create_user.py

Hoặc truyền tham số thẳng (không cần nhập tay):
    python create_user.py --role admin --email admin@clinic.com --password Admin1234 --name "Nguyen Van A"
    python create_user.py --role receptionist --email letan@clinic.com --password Letan123 --name "Le Thi B"
"""

import asyncio
import argparse
import sys
import uuid
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker

# ── đọc DATABASE_URL từ .env ──────────────────────────────────────────────────
import os
from pathlib import Path

env_path = Path(__file__).parent / ".env"
if env_path.exists():
    for line in env_path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, _, v = line.partition("=")
            os.environ.setdefault(k.strip(), v.strip())

DATABASE_URL = os.environ.get("DATABASE_URL", "")
if not DATABASE_URL:
    sys.exit("❌  DATABASE_URL không tìm thấy trong .env")

# ── imports app ───────────────────────────────────────────────────────────────
sys.path.insert(0, str(Path(__file__).parent))
from app.core.security import hash_password
from app.models.user import User, UserRole
from app.models.admin import Admin
from app.models.receptionist import Receptionist

SUPPORTED_ROLES = {"admin", "super_admin", "receptionist"}

# ── arg parse ─────────────────────────────────────────────────────────────────
parser = argparse.ArgumentParser(description="Tạo tài khoản admin / receptionist")
parser.add_argument("--role",     help="admin | super_admin | receptionist")
parser.add_argument("--email",    help="Email đăng nhập")
parser.add_argument("--password", help="Mật khẩu")
parser.add_argument("--name",     help="Họ tên đầy đủ")
args = parser.parse_args()


def prompt(label: str, default: str = "") -> str:
    val = input(f"{label}{f' [{default}]' if default else ''}: ").strip()
    return val or default


async def main():
    role_input     = args.role     or prompt("Role (admin / super_admin / receptionist)", "admin")
    email_input    = args.email    or prompt("Email")
    password_input = args.password or prompt("Password")
    name_input     = args.name     or prompt("Họ tên")

    if role_input not in SUPPORTED_ROLES:
        sys.exit(f"❌  Role '{role_input}' không hợp lệ. Chọn: {', '.join(SUPPORTED_ROLES)}")
    if not email_input or not password_input or not name_input:
        sys.exit("❌  Email, password và họ tên không được để trống.")

    engine = create_async_engine(DATABASE_URL, echo=False)
    async_session = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with async_session() as db:
        # Kiểm tra email trùng
        from sqlalchemy import select
        existing = (await db.execute(select(User).where(User.email == email_input))).scalar_one_or_none()
        if existing:
            sys.exit(f"❌  Email '{email_input}' đã tồn tại (role: {existing.role.value})")

        user_id = uuid.uuid4()
        user = User(
            id=user_id,
            email=email_input,
            hashed_password=hash_password(password_input),
            role=UserRole(role_input),
            is_active=True,
        )
        db.add(user)
        await db.flush()

        if role_input in ("admin", "super_admin"):
            profile = Admin(admin_id=user_id, full_name=name_input)
        else:
            profile = Receptionist(receptionist_id=user_id, full_name=name_input)

        db.add(profile)
        await db.commit()

        print(f"\n✅  Tạo thành công!")
        print(f"   Role    : {role_input}")
        print(f"   Email   : {email_input}")
        print(f"   Họ tên  : {name_input}")
        print(f"   User ID : {user_id}")

    await engine.dispose()


asyncio.run(main())
