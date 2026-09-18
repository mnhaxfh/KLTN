from fastapi import HTTPException, status


class DoctorService:
    def __init__(self, appointment_repo, patient_repo, record_repo, notification_service=None):
        self.appointment_repo = appointment_repo
        self.patient_repo = patient_repo
        self.record_repo = record_repo
        self.notification_service = notification_service

    async def get_dashboard(self, doctor_id):
        return await self.appointment_repo.get_doctor_dashboard_stats(doctor_id)

    async def get_patient_detail(self, doctor_id, patient_id):
        has_relation = await self.appointment_repo.exists_between(doctor_id, patient_id)
        if not has_relation:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "No appointment history with this patient")
        patient = await self.patient_repo.get_by_id(patient_id)
        if not patient:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found")
        records = await self.record_repo.list_by_patient(patient_id)
        history = await self.appointment_repo.list_between(doctor_id, patient_id)
        return patient, records, history

    async def diagnose(self, doctor_id, appointment_id, diagnosis: str, prescription: str | None):
        appt = await self.appointment_repo.get_by_id(appointment_id)
        if not appt or appt.doctor_id != doctor_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your appointment")
        if appt.status.value not in ("confirmed", "completed"):
            # Tự động chuyển sang confirmed nếu đang pending khi bác sĩ khám
            await self.appointment_repo.update_status(appt, "confirmed")

        record = await self.record_repo.get_by_appointment_id(appointment_id)
        if not record:
            # Tìm hồ sơ bệnh nhân từ dentAI liên quan nếu chưa gắn appointment_id
            patient_records = await self.record_repo.list_by_patient(appt.patient_id)
            for pr in patient_records:
                if pr.appointment_id == appointment_id or (pr.source == "dentai" and not pr.appointment_id):
                    record = pr
                    await self.record_repo.update(record, {"appointment_id": appointment_id, "doctor_id": doctor_id})
                    break

        if record:
            record = await self.record_repo.update(record, {"doctor_diagnosis": diagnosis, "prescription": prescription, "doctor_id": doctor_id})
        else:
            record = await self.record_repo.create(
                patient_id=appt.patient_id, doctor_id=doctor_id, appointment_id=appointment_id,
                chat_session_id=appt.chat_session_id,
                doctor_diagnosis=diagnosis, prescription=prescription,
            )

        await self.appointment_repo.update_status(appt, "completed")

        if self.notification_service:
            await self.notification_service.notify(
                appt.patient_id,
                "Kết quả chẩn đoán đã sẵn sàng",
                diagnosis[:100],
                "APPOINTMENT",
                {"appointment_id": str(appt.id)},
            )
        return record
