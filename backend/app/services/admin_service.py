from fastapi import HTTPException, status

class AdminService:
    def __init__(self, doctor_repo, admin_repo):
        self.doctor_repo = doctor_repo
        self.admin_repo = admin_repo

    async def approve_doctor(self, admin_id, doctor_id, ip_address: str | None = None):
        doctor = await self.doctor_repo.get_by_id(doctor_id)
        if not doctor:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Doctor not found")
        if doctor.approval_status.value == "approved":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Doctor already approved")

        updated = await self.doctor_repo.update(doctor, {"approval_status": "approved"})
        await self.admin_repo.log_action(
            admin_id, action="APPROVE_DOCTOR", target_table="doctors", target_id=doctor_id,
            description=f"Approved doctor {doctor.full_name}",
            ip_address=ip_address,
        )
        return updated