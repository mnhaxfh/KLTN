from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.chat_session import ChatSession
from app.models.chat_message import ChatMessage, MessageRole
from app.models.message_attachment import MessageAttachment


class ChatRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create_session(self, patient_id, twin_id=None, llm_model_used: str | None = None) -> ChatSession:
        session = ChatSession(
            patient_id=patient_id,
            twin_id=twin_id,
            llm_model_used=llm_model_used,
        )
        self.db.add(session)
        await self.db.commit()
        await self.db.refresh(session)
        return session

    async def get_session(self, session_id) -> ChatSession | None:
        result = await self.db.execute(select(ChatSession).where(ChatSession.id == session_id))
        return result.scalar_one_or_none()

    async def get_messages(self, session_id) -> list[ChatMessage]:
        result = await self.db.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.created_at)
        )
        return result.scalars().all()

    async def save_message(self, session_id, role: MessageRole, content: str) -> ChatMessage:
        msg = ChatMessage(session_id=session_id, role=role, content=content)
        self.db.add(msg)
        await self.db.commit()
        await self.db.refresh(msg)
        return msg

    async def get_message_with_session(self, message_id) -> tuple[ChatMessage, ChatSession] | None:
        result = await self.db.execute(
            select(ChatMessage, ChatSession)
            .join(ChatSession, ChatSession.id == ChatMessage.session_id)
            .where(ChatMessage.id == message_id)
        )
        return result.first()

    async def save_attachment(self, message_id, file_url: str, file_type: str, file_size: int | None) -> MessageAttachment:
        attachment = MessageAttachment(
            message_id=message_id,
            file_url=file_url,
            file_type=file_type,
            file_size=file_size,
        )
        self.db.add(attachment)
        await self.db.commit()
        await self.db.refresh(attachment)
        return attachment

    async def get_attachments_by_session(self, session_id) -> list[MessageAttachment]:
        result = await self.db.execute(
            select(MessageAttachment)
            .join(ChatMessage, ChatMessage.id == MessageAttachment.message_id)
            .where(ChatMessage.session_id == session_id)
        )
        return result.scalars().all()

    async def get_attachment_with_session(self, attachment_id) -> tuple[MessageAttachment, ChatSession] | None:
        result = await self.db.execute(
            select(MessageAttachment, ChatSession)
            .join(ChatMessage, ChatMessage.id == MessageAttachment.message_id)
            .join(ChatSession, ChatSession.id == ChatMessage.session_id)
            .where(MessageAttachment.id == attachment_id)
        )
        return result.first()
