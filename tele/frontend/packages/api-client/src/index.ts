export {
  TELE_ROUTES,
  RETIRED_PATIENT_ROUTES,
  RETIRED_STAFF_ROUTES,
  teleEntryTarget,
} from "./routePolicy";
export { createApiClient } from "./axiosInstance";
export { createAuthApi } from "./authApi";
export type { UserOut } from "./authApi";
export { useAuthStore } from "./authStore";
export { profileText } from './displayProfile';
export { logoutToDentAI } from "./sessionRevocation";
export { createPatientApi } from "./patientApi";
export type {
  PatientProfileOut,
  PatientProfileUpdate,
  PatientDashboardOut,
  UpcomingAppointmentOut,
  LatestAiResultOut,
  LatestPrescriptionOut,
} from "./patientApi";
export { createChatApi } from "./chatApi";
export type {
  TwinPublicOut,
  ChatSessionOut,
  ChatHistoryOut,
  ChatMessageOut,
  MessageAttachmentOut,
} from "./chatApi";
export { createMedicalApi } from "./medicalApi";
export type {
  MedicalRecordOut,
  MedicalRecordSummaryOut,
  MedicalRecordDetailOut,
} from "./medicalApi";
export { createMedicalRecordApi } from "./medicalRecordApi";
export type { AiAssetPreview, AiPreviewResponse } from "./medicalRecordApi";
export { createAppointmentApi } from "./appointmentApi";
export { createAppointmentChangeApi } from './appointmentChangeApi';
export type { ChangeRequestFilters, ProposalPayload, PhoneDecisionPayload, PatientDecisionPayload, ProposalOption, ProposalOptions } from './appointmentChangeApi';
export type { ChangeKind, ChangeStatus, ChangeRequest, ChangeRequestPayload, ChangeRequestDetail,
  ChangeEvent, ChangeRequestPage, ChangeProposal } from './appointmentChangeApi';
export type {
  AppointmentOut,
  CompletedAppointmentHistoryOut,
  AppointmentCreate,
  StatusUpdatePayload,
  DoctorOption,
  DoctorReassignmentOptions,
  DoctorReassignmentPayload,
} from "./appointmentApi";
export { createNotificationApi } from "./notificationApi";
export { connectNotificationSocket } from "./notificationSocket";
export { createDoctorApi } from "./doctorApi";
export type { DoctorPatientAppointment, DoctorPatientRecord } from "./doctorApi";
export { createAdminApi } from "./adminApi";
export { createVideoApi } from "./videoApi";
export type { RoomStatus } from "./videoApi";
export { createTranscriptApi } from "./transcriptApi";
export type { TranscriptSegmentOut, TreatmentRecordOut, TranscriptGapOut, TranscriptViewOut } from "./transcriptApi";
export { createLiveScribeApi, LIVE_SCRIBE_FIELDS } from "./liveScribeApi";
export type {
  LiveScribeField, LiveScribeItem, LiveScribeClinicalDraft, LiveScribeSnapshot,
  LiveScribeResponse, LiveScribeOperation,
} from "./liveScribeApi";
export { createScheduleApi } from "./scheduleApi";
export type {
  BookingDateOut,
  BookingDoctorOut,
  BookingDoctorProfileOut,
  BookingSlotOut,
  DoctorBookingSlotsOut,
  BookingDate,
  BookingDoctor,
  BookingSlot,
  DoctorBookingSlots,
} from "./scheduleApi";

export { refreshAppointmentViews, applyAppointmentNotification } from "./appointmentSync";
export { appointmentNotificationTarget, validAppointmentId } from './appointmentNavigation';
export { bootstrapTeleSession, teleSessionsEnabled, startTeleSessionSync, acceptTeleSsoSession,
  captureTeleSsoAttempt, getTeleSessionGeneration, getTeleRequestContext, isTeleRequestCurrent } from './browserSession';
export { captureTeleSessionOwner, fetchTeleAsset } from './requestSession';
