"""Cùng một phép chuẩn hóa cho đồng bộ hồ sơ và xác nhận qua điện thoại."""
import re


def normalize_contact_phone(value):
    digits = re.sub(r"[\s().+-]", "", value or "")
    if not digits.isascii() or not digits.isdigit():
        return None
    if digits.startswith("84"):
        digits = "0" + digits[2:]
    return digits if 9 <= len(digits) <= 11 else None
