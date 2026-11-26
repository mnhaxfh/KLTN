// Chỉ làm mất hiệu lực bộ nhớ đệm; dữ liệu và quyền luôn được đọc lại từ API.
interface AppointmentCache {
  invalidateQueries(filters: { queryKey: readonly unknown[] }): Promise<unknown>;
  resetQueries(filters: { queryKey: readonly unknown[] }): Promise<unknown>;
}
export function refreshAppointmentViews(cache: AppointmentCache) {
  for (const queryKey of [
    ['notifications'], ['appointments'], ['appointment'], ['video', 'room'],
    ['patient', 'dashboard'], ['doctor', 'dashboard'],
    ['booking-dates'], ['booking-doctors'], ['booking-slots'],
    ['available-dates'], ['available-doctors'], ['available-times'],
    ['schedule'], ['slots'], ['schedule-overview'],
    ['appointment-change-requests'], ['appointment-change-request'], ['appointment-change-proposals'],
    ['appointment-change-options'],
  ]) void cache.invalidateQueries({ queryKey });
}
export function applyAppointmentNotification(
  cache: AppointmentCache,
  event: { event: string; type?: string; data?: Record<string, unknown> },
) {
  if (event.event === 'notification') void cache.invalidateQueries({ queryKey: ['notifications'] });
  if (event.data?.action === 'doctor_changed') {
    for (const queryKey of [
      ['appointment'], ['medical-records'], ['medical-record-by-appointment'], ['patient-medical-records'],
      ['doctor', 'patient'], ['patientDetail'], ['clinicalContext'], ['video', 'room'],
    ]) void cache.resetQueries({ queryKey });
  }
  if (event.type === 'APPOINTMENT' || event.event.startsWith('appointment_') ||
      event.event === 'new_appointment' || typeof event.data?.appointment_id === 'string') {
    refreshAppointmentViews(cache);
    void cache.invalidateQueries({ queryKey: ['medical-records'] });
    void cache.invalidateQueries({ queryKey: ['medical-record-by-appointment'] });
    void cache.invalidateQueries({ queryKey: ['patient-medical-records'] });
  }
}
