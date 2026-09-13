# Import all models here so Alembic can detect them for autogenerate
from app.models.user import User
from app.models.patient import Patient
from app.models.doctor import Doctor
from app.models.doctor_digital_twin import DoctorDigitalTwin
from app.models.chat_session import ChatSession
from app.models.chat_message import ChatMessage
from app.models.message_attachment import MessageAttachment
from app.models.medical_record import MedicalRecord
from app.models.appointment import Appointment
from app.models.admin import Admin
from app.models.admin_audit_log import AdminAuditLog
from app.models.video_call_log import VideoCallLog
from app.models.notification import Notification
from app.models.device_token import DeviceToken
from app.models.transcript_segment import TranscriptSegment