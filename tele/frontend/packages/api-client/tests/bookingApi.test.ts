import assert from "node:assert/strict";
import test from "node:test";
import type { AxiosInstance, AxiosRequestConfig } from "axios";
import { createAppointmentApi } from "../src/appointmentApi.ts";
import type { AppointmentCreate } from "../src/appointmentApi.ts";
import { createScheduleApi } from "../src/scheduleApi.ts";
import type {
  BookingDateOut,
  BookingDoctorOut,
  DoctorBookingSlotsOut,
} from "../src/scheduleApi.ts";

interface ApiCall {
  url: string;
  data?: unknown;
  config?: AxiosRequestConfig;
}

function recordedApi(response: unknown) {
  const calls: ApiCall[] = [];
  const api = {
    get: (url: string, config?: AxiosRequestConfig) => {
      calls.push({ url, config });
      return Promise.resolve({ data: response });
    },
    post: (url: string, data?: unknown, config?: AxiosRequestConfig) => {
      calls.push({ url, data, config });
      return Promise.resolve({ data: response });
    },
  } as unknown as AxiosInstance;
  return { api, calls };
}

test("ngày đặt lịch gửi khoảng ngày và tín hiệu hủy tới đúng API mới", async () => {
  const response: BookingDateOut[] = [
    { date: "2035-11-01", has_available_slot: true },
  ];
  const { api, calls } = recordedApi(response);
  const signal = new AbortController().signal;
  assert.equal(
    await createScheduleApi(api).getBookingDates(
      "2035-11-01",
      "2035-11-30",
      signal,
    ),
    response,
  );
  assert.deepEqual(calls, [
    {
      url: "/schedule/booking/dates",
      config: {
        params: { from_date: "2035-11-01", to_date: "2035-11-30" },
        signal,
      },
    },
  ]);
});

test("lịch theo bác sĩ và danh mục gửi đúng bộ lọc và tín hiệu hủy", async () => {
  const { api, calls } = recordedApi([]);
  const schedules = createScheduleApi(api);
  const signal = new AbortController().signal;
  await schedules.getBookingDoctorDirectory(signal);
  await schedules.getBookingDoctorDates("doctor-a", "2035-11-01", "2035-11-30", signal);
  assert.deepEqual(calls, [
    { url: "/schedule/booking/doctor-directory", config: { signal } },
    {
      url: "/schedule/booking/doctor-dates",
      config: { params: { doctor_id: "doctor-a", from_date: "2035-11-01", to_date: "2035-11-30" }, signal },
    },
  ]);
});

test("danh sách bác sĩ giữ thông tin hết chỗ và tín hiệu hủy", async () => {
  const response: BookingDoctorOut[] = [
    {
      doctor_id: "doctor-a",
      full_name: "Bác sĩ A",
      specialty: null,
      available_slot_count: 0,
      can_book: false,
    },
  ];
  const { api, calls } = recordedApi(response);
  const signal = new AbortController().signal;
  assert.equal(
    await createScheduleApi(api).getBookingDoctors("2035-11-01", signal),
    response,
  );
  assert.deepEqual(calls, [
    {
      url: "/schedule/booking/doctors",
      config: { params: { target_date: "2035-11-01" }, signal },
    },
  ]);
});

test("giờ khám luôn truy vấn theo đúng bác sĩ/ngày và giữ thời gian máy chủ", async () => {
  const response: DoctorBookingSlotsOut = {
    doctor_id: "doctor-a",
    target_date: "2035-11-01",
    server_time: "2035-11-01T08:00:00+07:00",
    earliest_booking_at: "2035-11-01T09:00:00+07:00",
    slots: [
      {
        start_time: "2035-11-01T09:00:00+07:00",
        end_time: "2035-11-01T09:30:00+07:00",
        status: "BOOKED",
        can_book: false,
        unavailable_reason: "booked",
      },
    ],
  };
  const { api, calls } = recordedApi(response);
  const signal = new AbortController().signal;
  assert.equal(
    await createScheduleApi(api).getBookingSlots(
      "doctor-a",
      "2035-11-01",
      signal,
    ),
    response,
  );
  assert.deepEqual(calls, [
    {
      url: "/schedule/booking/slots",
      config: {
        params: { doctor_id: "doctor-a", target_date: "2035-11-01" },
        signal,
      },
    },
  ]);
});

test("lỗi hủy request được trả nguyên cho React Query, không thành dữ liệu rỗng", async () => {
  const cancelled = Object.assign(new Error("Đã hủy"), {
    code: "ERR_CANCELED",
  });
  const api = {
    get: () => Promise.reject(cancelled),
  } as unknown as AxiosInstance;
  const schedules = createScheduleApi(api);
  for (const request of [
    () => schedules.getBookingDates("2035-11-01", "2035-11-30"),
    () => schedules.getBookingDoctors("2035-11-01"),
    () => schedules.getBookingSlots("doctor-a", "2035-11-01"),
  ]) {
    await assert.rejects(request(), (error) => error === cancelled);
  }
});

test("API lịch trống cũ cho lễ tân vẫn giữ đường dẫn và tham số", async () => {
  const { api, calls } = recordedApi([]);
  const schedules = createScheduleApi(api);
  await schedules.getAvailableDates("2035-11-01", "2035-11-30");
  await schedules.getAvailableDoctors("2035-11-01");
  await schedules.getAvailableTimes("2035-11-01");
  assert.deepEqual(calls, [
    {
      url: "/schedule/available-dates",
      config: { params: { from_date: "2035-11-01", to_date: "2035-11-30" } },
    },
    {
      url: "/schedule/available-doctors",
      config: { params: { target_date: "2035-11-01" } },
    },
    {
      url: "/schedule/available-times",
      config: { params: { target_date: "2035-11-01" } },
    },
  ]);
});

test("đặt lịch gửi bác sĩ đã chọn và giữ nguyên Idempotency-Key khi gửi lại", async () => {
  const response = {
    id: "appointment-a",
    doctor_id: "doctor-a",
    status: "confirmed",
  };
  const payload: AppointmentCreate = {
    doctor_id: "doctor-a",
    scheduled_at: "2035-11-01T10:00:00+07:00",
    reason: "Đau răng",
    medical_record_id: "record-a",
    context_ref: { case_ref: "case-a", image_ref: "image-a" },
  };
  const { api, calls } = recordedApi(response);
  const appointments = createAppointmentApi(api);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    assert.equal(
      await appointments.create(payload, "booking-request-a"),
      response,
    );
  }
  assert.deepEqual(
    calls,
    [0, 1].map(() => ({
      url: "/appointments",
      data: payload,
      config: { headers: { "Idempotency-Key": "booking-request-a" } },
    })),
  );
  assert.equal(Object.hasOwn(payload, "duration_minutes"), false);
});
