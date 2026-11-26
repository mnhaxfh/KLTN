# Import all models here so Alembic can detect them for autogenerate
from app.models.user import User
from app.models.account_state import DentAIAccountState
from app.models.patient import Patient
from app.models.doctor import Doctor
from app.models.doctor_digital_twin import DoctorDigitalTwin
from app.models.chat_session import ChatSession
from app.models.chat_message import ChatMessage
from app.models.message_attachment import MessageAttachment
from app.models.medical_record import MedicalRecord
from app.models.appointment import Appointment
from app.models.appointment_booking_request import AppointmentBookingRequest
from app.models.appointment_change import (AppointmentChangeRequest, AppointmentChangeProposal,
                                         AppointmentChangeDecision, AppointmentChangeEvent, AppointmentChangeOperation)
from app.models.admin import Admin
from app.models.admin_audit_log import AdminAuditLog
from app.models.system_audit_log import SystemAuditLog
from app.models.video_call_log import VideoCallLog
from app.models.livekit_event import LiveKitEvent
from app.models.notification import Notification
from app.models.device_token import DeviceToken
from app.models.transcript_segment import TranscriptSegment
from app.models.transcript_gap import TranscriptGap
from app.models.live_scribe import LiveScribeDraft
from app.models.webhook_outbox import WebhookOutbox, SyncCheckpoint
from app.models.doctor_schedule import DoctorSchedule
from app.models.doctor_time_slot import DoctorTimeSlot
from app.models.receptionist import Receptionist
