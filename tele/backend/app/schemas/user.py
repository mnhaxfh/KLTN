# app/schemas/user.py — mở rộng enum role đã có
class UserRole(str, enum.Enum):
    patient = "patient"
    doctor = "doctor"
    admin = "admin"
    super_admin = "super_admin"
    receptionist = "receptionist"  # MỚI