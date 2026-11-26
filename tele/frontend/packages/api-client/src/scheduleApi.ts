// packages/api-client/src/scheduleApi.ts
import type { AxiosInstance } from "axios";

export interface BookingDateOut {
  date: string;
  has_available_slot: boolean;
}

export interface BookingDoctorProfileOut {
  doctor_id: string;
  full_name: string;
  specialty: string | null;
}

export interface BookingDoctorOut extends BookingDoctorProfileOut {
  available_slot_count: number;
  can_book: boolean;
}

export interface BookingSlotOut {
  start_time: string;
  end_time: string;
  status: "AVAILABLE" | "RESERVED" | "BOOKED" | "BLOCKED";
  can_book: boolean;
  unavailable_reason:
    "past" | "too_soon" | "booked" | "reserved" | "blocked" | null;
}

export interface DoctorBookingSlotsOut {
  doctor_id: string;
  target_date: string;
  server_time: string;
  earliest_booking_at: string;
  slots: BookingSlotOut[];
}

export type BookingDate = BookingDateOut;
export type BookingDoctor = BookingDoctorOut;
export type BookingSlot = BookingSlotOut;
export type DoctorBookingSlots = DoctorBookingSlotsOut;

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
      api
        .post("/schedule/workdays", { work_date: workDate })
        .then((r) => r.data),

    unregisterWorkday: (scheduleId: string) =>
      api.delete(`/schedule/workdays/${scheduleId}`),

    // ── Receptionist: quản lý lịch cả tháng cho bất kỳ bác sĩ nào ─────────
    bulkSetMonth: (
      doctorId: string,
      year: number,
      month: number,
      workDays: number[],
    ) =>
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

    // ── Bệnh nhân: chọn ngày, bác sĩ trực và khung giờ của bác sĩ ────────────
    getBookingDates: (
      fromDate: string,
      toDate: string,
      signal?: AbortSignal,
    ): Promise<BookingDateOut[]> =>
      api
        .get<BookingDateOut[]>("/schedule/booking/dates", {
          params: { from_date: fromDate, to_date: toDate },
          signal,
        })
        .then((r) => r.data),

    getBookingDoctorDirectory: (signal?: AbortSignal): Promise<BookingDoctorProfileOut[]> =>
      api
        .get<BookingDoctorProfileOut[]>("/schedule/booking/doctor-directory", { signal })
        .then((r) => r.data),

    getBookingDoctorDates: (
      doctorId: string,
      fromDate: string,
      toDate: string,
      signal?: AbortSignal,
    ): Promise<BookingDateOut[]> =>
      api
        .get<BookingDateOut[]>("/schedule/booking/doctor-dates", {
          params: { doctor_id: doctorId, from_date: fromDate, to_date: toDate },
          signal,
        })
        .then((r) => r.data),

    getBookingDoctors: (
      targetDate: string,
      signal?: AbortSignal,
    ): Promise<BookingDoctorOut[]> =>
      api
        .get<BookingDoctorOut[]>("/schedule/booking/doctors", {
          params: { target_date: targetDate },
          signal,
        })
        .then((r) => r.data),

    getBookingSlots: (
      doctorId: string,
      targetDate: string,
      signal?: AbortSignal,
    ): Promise<DoctorBookingSlotsOut> =>
      api
        .get<DoctorBookingSlotsOut>("/schedule/booking/slots", {
          params: { doctor_id: doctorId, target_date: targetDate },
          signal,
        })
        .then((r) => r.data),

    // ── Lịch trống gộp dùng cho luồng quản lý/đổi lịch hiện có ──────────────
    getAvailableDates: (fromDate: string, toDate: string) =>
      api
        .get("/schedule/available-dates", {
          params: { from_date: fromDate, to_date: toDate },
        })
        .then((r) => r.data),

    getAvailableDoctors: (targetDate: string) =>
      api
        .get("/schedule/available-doctors", {
          params: { target_date: targetDate },
        })
        .then((r) => r.data),

    getAvailableTimes: (targetDate: string) =>
      api
        .get("/schedule/available-times", {
          params: { target_date: targetDate },
        })
        .then((r) => r.data),
  };
}
