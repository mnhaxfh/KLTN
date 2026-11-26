export function validAppointmentId(value: string | null): value is string {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
}
const CHANGE_ACTIONS = new Set([
  'change_requested', 'change_received', 'change_request_rejected', 'change_request_withdrawn',
  'change_superseded', 'change_proposed', 'change_withdrawn', 'change_rejected',
  'change_expired', 'change_unavailable', 'doctor_changed', 'rescheduled', 'cancelled',
]);
export function appointmentNotificationTarget(item: {
  type: string | null; data: Record<string, unknown> | null;
}, role?: string) {
  if (item.type !== 'APPOINTMENT') return null;
  if (role === 'admin') return '/receptionist/schedules';
  const id = item.data?.appointment_id;
  return typeof id === 'string' && validAppointmentId(id) &&
    typeof item.data?.action === 'string' && CHANGE_ACTIONS.has(item.data.action)
    ? `/appointments?appointment_id=${encodeURIComponent(id)}` : '/appointments';
}
