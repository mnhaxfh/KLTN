// packages/api-client/src/scheduleApi.ts
import type { AxiosInstance } from "axios";

export function createScheduleApi(api: AxiosInstance) {
  return {
    // ── Doctor: tự quản lý ngày làm việc ──────────────────────────────────
    // doctorId chỉ truyền khi gọi với role receptionist
    listMyWorkdays: (fromDate: string, toDate: string, doctorId?: string) =>
      api
        .get("/schedule/workdays", {
          params: {
            from_date: fromDate,
            to_date: toDate,
            ...(doctorId ? { doctor_id: doctorId } : {}),
          },
        })
        .then((r) => r.data),

    registerWorkday: (workDate: string) =>
      api.post("/schedule/workdays", { work_date: workDate }).then((r) => r.data),

    unregisterWorkday: (scheduleId: string) =>
      api.delete(`/schedule/workdays/${scheduleId}`),

    // ── Receptionist: quản lý lịch cả tháng cho bất kỳ bác sĩ nào ─────────
    bulkSetMonth: (doctorId: string, year: number, month: number, workDays: number[]) =>
      api
        .put(`/schedule/workdays/bulk-month`, {
          year,
          month,
          work_days: workDays,
          doctor_id: doctorId,
        })
        .then((r) => r.data),

    // ── Doctor: xem + block/unblock slot trong 1 ngày ────────────────────────
    getSlots: (targetDate: string) =>
      api
        .get("/schedule/slots", { params: { target_date: targetDate } })
        .then((r) => r.data),

    blockSlot: (slotId: string) =>
      api.put(`/schedule/slots/${slotId}/block`).then((r) => r.data),

    unblockSlot: (slotId: string) =>
      api.put(`/schedule/slots/${slotId}/unblock`).then((r) => r.data),

    // ── Patient: xem slot trống ────────────────────────────────────────────
    getAvailableDates: (fromDate: string, toDate: string) =>
      api
        .get("/schedule/available-dates", { params: { from_date: fromDate, to_date: toDate } })
        .then((r) => r.data),

    getAvailableTimes: (targetDate: string) =>
      api
        .get("/schedule/available-times", { params: { target_date: targetDate } })
        .then((r) => r.data),
  };
}
