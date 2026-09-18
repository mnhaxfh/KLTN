export { createApiClient } from "./axiosInstance";
export { createAuthApi } from "./authApi";
export type { UserOut } from "./authApi";
export { useAuthStore } from "./authStore";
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
export { createAppointmentApi } from "./appointmentApi";
export type { AppointmentOut, AppointmentCreate } from "./appointmentApi";
export { createNotificationApi } from "./notificationApi";
export { connectNotificationSocket } from "./notificationSocket";
export { createDoctorApi } from "./doctorApi";
export { createAdminApi } from "./adminApi";
export { createVideoApi } from "./videoApi";
export { createTranscriptApi } from "./transcriptApi";
export type { TranscriptSegmentOut, TreatmentRecordOut } from "./transcriptApi";
export { createScheduleApi } from "./scheduleApi";
