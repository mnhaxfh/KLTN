import json
import re
from fastapi import HTTPException, status
from app.repositories.chat_repository import ChatRepository
from app.repositories.twin_repository import TwinRepository
from app.repositories.medical_record_repository import MedicalRecordRepository
from app.models.chat_message import MessageRole
from app.utils.llama_client import get_digital_twin_reply, analyze_image, get_llama_completion_json
from app.utils.prompts import TRIAGE_EXTRACTION_PROMPT
from app.utils.storage_client import create_internal_download_url, upload_medical_image
from app.websocket.manager import manager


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

        await self.chat_repo.save_message(session_id, MessageRole.user, content)
        history_msgs = await self.chat_repo.get_messages(session_id)
        valid_msgs = [m for m in history_msgs if m.content and not m.content.startswith("[Lỗi:")]
        history = [{"role": m.role.value, "content": m.content} for m in valid_msgs][-10:]

        # QUAN TRỌNG: dùng get_digital_twin_reply thay vì gọi thẳng stream_llama_response
        # với 1 system_prompt tĩnh. get_digital_twin_reply là nơi đếm số câu đã hỏi
        # (_count_assistant_turns) và CHỐT chuyển sang BOOKING_CTA_MESSAGE bằng code khi
        # đủ MAX_TRIAGE_QUESTIONS — không phụ thuộc model có tự biết dừng hỏi hay không.
        # Gọi thẳng stream_llama_response ở đây (như code cũ) bỏ qua hoàn toàn cơ chế
        # chốt lịch, khiến bot cứ hỏi/nói lan man mãi không chuyển hướng đặt lịch.
        full_response = ""
        async for chunk in get_digital_twin_reply(history):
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
                "id": msg.id,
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
            internal_image_url = await create_internal_download_url(image_url)
            result = await analyze_image(internal_image_url, twin.vision_analysis_style, twin.base_model)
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

    async def extract_triage(self, session_id, patient_id):
        session = await self.chat_repo.get_session(session_id)
        if not session or session.patient_id != patient_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")

        history_msgs = await self.chat_repo.get_messages(session_id)
        history = [{"role": m.role.value, "content": m.content} for m in history_msgs]

        # QUAN TRỌNG: history lấy từ DB luôn kết thúc bằng lượt "assistant" (bot vừa mời đặt
        # lịch, bệnh nhân mới bấm nút trích xuất ngay sau đó). Gửi thẳng history nguyên bản
        # khiến cuộc hội thoại kết thúc bằng assistant -> model được yêu cầu generate thêm 1
        # assistant nữa ngay sau chính nó, nhiều chat template (kể cả Qwen3.5) bị rối và trả
        # EOS ngay lập tức (content rỗng). Luôn phải thêm 1 lượt "user" ở cuối trước khi gửi.
        history_with_trigger = history  # get_llama_completion_json tự thêm trigger nếu cần

        raw = await get_llama_completion_json(history_with_trigger, TRIAGE_EXTRACTION_PROMPT)

        result = self._parse_triage_json(raw)

        if result:
            diagnosis_text = result.get(
                "ai_diagnosis_text",
                "Không thể trích xuất tự động — cần bác sĩ xem trực tiếp.",
            )
            metadata = {
                "chief_complaint": result.get("chief_complaint"),
                "symptoms": result.get("symptoms", []),
                "duration": result.get("duration"),
                "severity": result.get("severity"),
                "suggested_specialty": result.get("suggested_specialty"),
                "urgency_level": result.get("urgency_level"),
                "confidence": result.get("confidence"),
                "recommend_emergency": result.get("recommend_emergency", False),
            }
        else:
            diagnosis_text = "Không thể trích xuất tự động — cần bác sĩ xem trực tiếp."
            metadata = None

        record = await self.record_repo.create(
            patient_id=patient_id,
            doctor_id=(await self.twin_repo.get_by_id(session.twin_id)).doctor_id if session.twin_id else None,
            chat_session_id=session_id,
            ai_diagnosis_text=diagnosis_text,
            ai_result_metadata=metadata,
        )
        return record, metadata

    @staticmethod
    def _parse_triage_json(raw: str) -> dict | None:
        """Parse khoan dung: bỏ markdown fence nếu có, rồi thử json.loads trực tiếp;
        nếu vẫn lỗi thì tự tìm khối {...} lớn nhất trong text và thử lại — y hệt logic
        đã kiểm chứng ở test_chatbot.py, không crash khi model trả sai format."""
        if not raw:
            return None
        cleaned = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        try:
            return json.loads(cleaned)
        except json.JSONDecodeError:
            pass
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            try:
                return json.loads(match.group(0))
            except json.JSONDecodeError:
                pass
        return None
