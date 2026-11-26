import type { AppointmentOut, ChangeKind, ChangeRequest, ChangeRequestPayload } from '@app/api-client';

export const CHANGE_KINDS: { value: ChangeKind; label: string }[] = [
  { value: 'doctor_change', label: 'Đổi bác sĩ phụ trách' },
  { value: 'reschedule', label: 'Đổi giờ khám' },
  { value: 'cancel', label: 'Đề nghị hủy lịch' },
];
export const CHANGE_STATUS: Record<string, string> = {
  open: 'Mới gửi', in_progress: 'Lễ tân đang xử lý', resolved: 'Đã giải quyết',
  rejected: 'Lễ tân từ chối yêu cầu', withdrawn: 'Đã rút yêu cầu', superseded: 'Không còn hiệu lực',
};
export const PROPOSAL_STATUS: Record<string, string> = {
  awaiting_patient: 'Chờ quyết định bệnh nhân', applied: 'Đã áp dụng', rejected: 'Bệnh nhân từ chối',
  expired: 'Hết hạn xác nhận', withdrawn: 'Lễ tân đã thu hồi', superseded: 'Đã được thay thế',
  unavailable: 'Phương án không còn khả dụng',
};
export const EVENT_LABELS: Record<string, string> = {
  created: 'Gửi yêu cầu', received: 'Lễ tân tiếp nhận', withdrawn: 'Bác sĩ rút yêu cầu',
  rejected: 'Lễ tân từ chối yêu cầu', superseded: 'Yêu cầu không còn hiệu lực', proposed: 'Lễ tân gửi phương án',
  proposal_withdrawn: 'Lễ tân thu hồi phương án', proposal_expired: 'Phương án hết hạn',
  proposal_unavailable: 'Phương án không còn khả dụng', patient_rejected: 'Bệnh nhân từ chối phương án',
  applied: 'Áp dụng phương án đã đồng ý', provider_cancelled: 'Cơ sở hủy lịch tư vấn',
};
export function canWithdrawChange(request: ChangeRequest, userId: string) {
  return request.requested_by_id === userId && request.is_current && ['open', 'in_progress'].includes(request.status);
}
export function buildChangePayload(appointment: AppointmentOut, kind: ChangeKind, reason: string,
  hint: string, urgent: boolean): ChangeRequestPayload {
  const text = [reason.trim(), kind === 'reschedule' && hint.trim() ? `Gợi ý thời gian cho lễ tân: ${hint.trim()}` : ''].filter(Boolean).join('\n');
  if (!reason.trim() || text.length > 1000) throw new Error('Lý do và gợi ý thời gian cần từ 1 đến 1000 ký tự.');
  if (!Number.isSafeInteger(appointment.schedule_revision) || (appointment.schedule_revision ?? -1) < 0)
    throw new Error('Chưa có phiên bản lịch hợp lệ. Vui lòng tải lại.');
  return { kind, expected_schedule_revision: appointment.schedule_revision!, reason_internal: text, is_urgent: urgent };
}
export function changeError(error: unknown) {
  const response = (error as { response?: { status: number; data?: { detail?: unknown } } })?.response;
  return { status: response?.status, uncertain: !response || response.status >= 500,
    message: typeof response?.data?.detail === 'string' ? response.data.detail :
      'Chưa nhận được kết quả từ máy chủ. Vui lòng tải lại hoặc gửi lại cùng yêu cầu.' };
}
