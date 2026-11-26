"""Áp dụng snapshot đã xác thực; phiên bản cũ không ghi đè số mới."""
from fastapi import HTTPException

from app.utils.phone import normalize_contact_phone


def apply_patient_contact(patient, phone_number, version):
    if version is None:  # Web cũ không có trường số liên hệ: giữ nguyên hồ sơ.
        return
    stored_version = patient.dentai_phone_version
    if stored_version is not None and version < stored_version:
        return
    phone = normalize_contact_phone(phone_number)
    if stored_version == version and patient.phone_number != phone:
        raise HTTPException(409, "Phiên bản số liên hệ không nhất quán.")
    patient.phone_number = phone
    patient.dentai_phone_version = version
