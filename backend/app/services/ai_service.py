from fastapi import HTTPException, status
from app.repositories.chat_repository import ChatRepository
from app.repositories.twin_repository import TwinRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.models.chat_message import MessageRole
from app.utils.llama_client import stream_llama_response, analyze_image
from app.utils.storage_client import upload_medical_image


class AIService:
    def __init__(self, chat_repo: ChatRepository, twin_repo: TwinRepository, record_repo: MedicalRecordRepository | None = None):
        self.chat_repo = chat_repo
        self.twin_repo = twin_repo
        self.record_repo = record_repo

    async def create_session(self, patient_id, twin_id):
        twin = await self.twin_repo.get_by_id(twin_id)
        if not twin or not twin.is_active:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Digital Twin not found or inactive")
        return await self.chat_repo.create_session(patient_id, twin_id, llm_model_used=twin.base_model)

    async def send_message_stream(self, session_id, patient_id, content: str):
        session = await self.chat_repo.get_session(session_id)
        if not session or session.patient_id != patient_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
        if session.status.value != "active":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Session is ended")

        twin = await self.twin_repo.get_by_id(session.twin_id) if session.twin_id else None
        await self.chat_repo.save_message(session_id, MessageRole.user, content)
        history_msgs = await self.chat_repo.get_messages(session_id)
        history = [{"role": m.role.value, "content": m.content} for m in history_msgs]

        full_response = ""
        async for chunk in stream_llama_response(
            history,
            system_prompt=twin.system_prompt if twin else None,
            lora_adapter=twin.lora_adapter_path if twin else None,
        ):
            full_response += chunk
            yield f"data: {chunk}\n\n"

        await self.chat_repo.save_message(session_id, MessageRole.assistant, full_response)
        yield "data: [DONE]\n\n"

    async def get_history(self, session_id, patient_id):
        session = await self.chat_repo.get_session(session_id)
        if not session or session.patient_id != patient_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")

        messages = await self.chat_repo.get_messages(session_id)
        attachments = await self.chat_repo.get_attachments_by_session(session_id)

        # nhóm attachment theo message_id
        att_map: dict = {}
        for att in attachments:
            att_map.setdefault(att.message_id, []).append(att)

        result = []
        for msg in messages:
            result.append({
                "role": msg.role.value,
                "content": msg.content,
                "read_at": msg.read_at,
                "created_at": msg.created_at,
                "attachments": att_map.get(msg.id, []),
            })
        return result

    async def attach_file(self, message_id, patient_id, file_bytes: bytes, content_type: str):
        found = await self.chat_repo.get_message_with_session(message_id)
        if not found:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Message not found")
        message, session = found
        if session.patient_id != patient_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your message")

        file_url = await upload_medical_image(file_bytes, content_type)
        return await self.chat_repo.save_attachment(
            message_id, file_url=file_url, file_type=content_type, file_size=len(file_bytes)
        )
    
    async def upload_and_analyze(
        self, patient_id, twin_id, file_bytes: bytes, content_type: str, chat_session_id=None
    ):
        twin = await self.twin_repo.get_by_id(twin_id)
        if not twin or not twin.is_active:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Digital Twin not found or inactive")

        if chat_session_id:
            session = await self.chat_repo.get_session(chat_session_id)
            if not session or session.patient_id != patient_id:
                raise HTTPException(status.HTTP_403_FORBIDDEN, "Chat session not found or not yours")

        image_url = await upload_medical_image(file_bytes, content_type)

        try:
            result = await analyze_image(image_url, twin.vision_analysis_style, twin.base_model)
            diagnosis_text = result.get("diagnosis_text")
            metadata = {
                "confidence": result.get("confidence"),
                "analyzed_images": [image_url],
                "key_symptoms": result.get("key_symptoms", []),
            }
        except Exception:
            diagnosis_text = "Không thể phân tích tự động — cần bác sĩ xem trực tiếp."
            metadata = {"analyzed_images": [image_url]}

        return await self.record_repo.create(
            patient_id=patient_id,
            doctor_id=twin.doctor_id,
            twin_id=twin.id,
            chat_session_id=chat_session_id,
            ai_diagnosis_text=diagnosis_text,
            ai_result_metadata=metadata,
        )
