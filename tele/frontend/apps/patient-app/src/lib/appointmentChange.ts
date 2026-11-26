import type {
  AppointmentOut,
  ChangeProposal,
  ChangeRequest,
} from "@app/api-client";

export const PROPOSAL_LABELS: Record<ChangeProposal["status"], string> = {
  awaiting_patient: "Chờ bạn phản hồi",
  applied: "Đã áp dụng",
  rejected: "Bạn đã từ chối",
  expired: "Hết hạn xác nhận",
  withdrawn: "Lễ tân đã thu hồi",
  superseded: "Đã được thay thế",
  unavailable: "Phương án không còn khả dụng",
};
export const REQUEST_LABELS: Record<ChangeRequest["status"], string> = {
  open: "Lễ tân đang tiếp nhận",
  in_progress: "Lễ tân đang xử lý",
  resolved: "Đã xử lý",
  rejected: "Yêu cầu đã kết thúc",
  withdrawn: "Yêu cầu đã được rút",
  superseded: "Yêu cầu không còn hiệu lực",
};
export { validAppointmentId, appointmentNotificationTarget } from '@app/api-client/src/appointmentNavigation.ts';
export function patientChangeLabel(a: AppointmentOut) {
  if (
    a.active_change_request &&
    a.latest_change_proposal?.request_id !== a.active_change_request.id
  )
    return "Đang có đề nghị điều chỉnh";
  const state = a.latest_change_proposal?.status as
    ChangeProposal["status"] | undefined;
  if (state && PROPOSAL_LABELS[state]) return PROPOSAL_LABELS[state];
  return a.active_change_request ? "Đang có đề nghị điều chỉnh" : "";
}
export function canPatientDecide(
  a: AppointmentOut,
  r: ChangeRequest,
  p: ChangeProposal,
  serverNow: number,
) {
  return (
    a.status === "confirmed" &&
    r.is_current &&
    ["open", "in_progress"].includes(r.status) &&
    r.appointment_id === a.id &&
    p.appointment_id === a.id &&
    p.request_id === r.id &&
    p.schedule_revision === a.schedule_revision &&
    p.status === "awaiting_patient" &&
    Number.isFinite(serverNow) &&
    serverNow <= Date.parse(p.expires_at)
  );
}
export function patientDecisionError(error: unknown) {
  const r = (
    error as { response?: { status: number; data?: { detail?: unknown } } }
  )?.response;
  return {
    status: r?.status,
    uncertain: !r || r.status >= 500,
    message:
      typeof r?.data?.detail === "string"
        ? r.data.detail
        : "Chưa nhận được kết quả. Vui lòng tải lại hoặc thử lại cùng phản hồi.",
  };
}
