from datetime import datetime

from fastapi import HTTPException, status
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.services.dentai_client import DentAIClient
from app.repositories.appointment_repository import AppointmentRepository
from app.core.medical_record_access import can_read_record, can_edit_record, annotate_record_access, history_call_query
from app.models.user import User
from app.services.medical_record_pdf import READABLE_PDF_STATUSES, annotate_report, annotate_reports, build_report_source
from app.utils.storage_client import PdfStorageUnavailable, pdf_exists


async def stored_pdf_exists(reference):
    try:
        return await pdf_exists(reference)
    except PdfStorageUnavailable as exc:
        raise HTTPException(503, "Kho PDF tạm thời không phản hồi. Vui lòng thử lại.") from exc

class MedicalRecordService:
    def __init__(self, repo: MedicalRecordRepository):
        self.repo = repo

    async def sync_dentai_history(self, current_user, *, strict=False) -> None:
        external_user_id = getattr(current_user, "external_user_id", None)
        if current_user.role.value != "patient" or not external_user_id:
            return

        client = DentAIClient()
        history = await client.get_patient_ai_history(external_user_id, strict=True) if strict else await client.get_patient_ai_history(external_user_id)
        for item in history:
            dental_case_id = item.get("dental_case_id")
            if not isinstance(dental_case_id, int):
                continue

            created_at = None
            created_at_text = item.get("created_at")
            if isinstance(created_at_text, str):
                try:
                    created_at = datetime.fromisoformat(created_at_text.replace("Z", "+00:00"))
                except ValueError:
                    pass

            metadata = {
                "source": "dentai",
                "dental_case_id": dental_case_id,
                "pushed_at": item.get("updated_at") or item.get("created_at"),
                "images": item.get("images", []),
            }
            await self.repo.upsert_dentai_case(
                patient_id=current_user.id,
                dental_case_id=dental_case_id,
                summary=item.get("summary") or None,
                metadata=metadata,
                created_at=created_at,
            )

    async def list_for_user(self, current_user):
        if current_user.role.value == "patient":
            await self.sync_dentai_history(current_user)
            from app.services.ai_case_context import annotate_booking_eligibility
            records = await annotate_reports(await self.repo.list_by_patient(current_user.id), self.repo.db, current_user)
            return await annotate_booking_eligibility(records, self.repo.db)
        elif current_user.role.value == "doctor":
            return await annotate_reports(await self.repo.list_readable_by_doctor(current_user.id), self.repo.db, current_user)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only patient or doctor can list medical records")

    async def list_by_patient_for_doctor(self, patient_id, current_user, call_appointment_id=None):
        if current_user.role.value != "doctor":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only doctor can access this endpoint")
        if not await AppointmentRepository(self.repo.db).has_clinical_relationship(current_user.id, patient_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "No confirmed/completed appointment with this patient")
        if call_appointment_id and await self.repo.db.scalar(history_call_query(current_user.id, patient_id, call_appointment_id)):
            patient = await self.repo.db.get(User, patient_id)
            await self.sync_dentai_history(patient, strict=True)
        # Quyền được đọc lại sau I/O/commit đồng bộ; call kết thúc trong lúc chờ
        # không được trả dữ liệu mở rộng từ bản kiểm tra trước đó.
        return await annotate_reports(await self.repo.list_readable_by_doctor(current_user.id, patient_id, call_appointment_id), self.repo.db, current_user)

    async def get_detail(self, record_id, current_user, *, verify_pdf=False):
        record = await self.repo.get_by_id(record_id)
        if not record:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")
        if current_user.role.value not in ("patient", "doctor") or not await can_read_record(record, current_user, self.repo.db):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your medical record")
        await annotate_report(record, self.repo.db)
        if verify_pdf and record.pdf_status in READABLE_PDF_STATUSES:
            if not await stored_pdf_exists(record.pdf_url):
                record.pdf_status = "missing"
            if not await can_read_record(record, current_user, self.repo.db):
                raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your medical record")
        return await annotate_record_access(record, current_user, self.repo.db)

    async def update(self, record_id, current_user, data: dict):
        if data.get("doctor_diagnosis") is not None and not data["doctor_diagnosis"].strip():
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Diagnosis must not be empty")
        record = await self.repo.get_by_id(record_id)
        if not record:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")
        if not await can_edit_record(record, current_user, self.repo.db):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the responsible doctor can edit this record")
        from app.services.dentai_webhook import lock_appointment, sync_record_edit
        if record.appointment_id:
            await lock_appointment(self.repo.db, record.appointment_id)
        await self.repo.db.refresh(record, with_for_update=True)
        # Recheck after locking: assignment may have changed while waiting.
        if not await can_edit_record(record, current_user, self.repo.db):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the responsible doctor can edit this record")
        previous = (record.doctor_diagnosis, record.prescription)
        record = await self.repo.update(record, data, commit=False)
        if previous != (record.doctor_diagnosis, record.prescription):
            await sync_record_edit(self.repo.db, record)
        await self.repo.db.commit()
        # The outbox flush updates server-generated timestamps again. Load
        # them explicitly before FastAPI serializes the async ORM instance.
        await self.repo.db.refresh(record)
        return await annotate_report(record, self.repo.db)

    async def attach_pdf(self, record_id, current_user, pdf_url: str, source_version: str | None = None):
        """Recheck the uploader after storage I/O, under the write locks."""
        record = await self.repo.get_by_id(record_id)
        if not record:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Medical record not found")
        from app.services.dentai_webhook import lock_appointment
        # Keep appointment -> record lock order consistent with consultation edits.
        if record.appointment_id:
            await lock_appointment(self.repo.db, record.appointment_id)
        await self.repo.db.refresh(record, with_for_update=True)
        if (record.deleted_at is not None or current_user.role.value != "doctor"
                or record.doctor_id != current_user.id
                or not await can_edit_record(record, current_user, self.repo.db)):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the responsible doctor can upload PDF")
        source = await build_report_source(record, self.repo.db)
        if not source.get("ready", True) or not source_version or source_version != source["version"]:
            raise HTTPException(status.HTTP_409_CONFLICT, "Nội dung phiếu đã thay đổi. Vui lòng tải lại bệnh án và tạo lại PDF.")
        if (record.pdf_url and record.pdf_source_version == source_version
                and await stored_pdf_exists(record.pdf_url)):
            record.report_source = source
            record.pdf_status = "ready"
            return record, False
        record = await self.repo.update_pdf_url(record, pdf_url, source_version)
        return await annotate_report(record, self.repo.db), True
