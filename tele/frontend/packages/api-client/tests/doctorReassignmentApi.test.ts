import assert from "node:assert/strict";
import test from "node:test";
import type { AxiosInstance, AxiosRequestConfig } from "axios";
import { createAppointmentApi } from "../src/appointmentApi.ts";

test("lấy bác sĩ thay thế theo lịch hẹn và truyền tín hiệu hủy, không dùng mốc đặt mới 60 phút", async () => {
  const signal = new AbortController().signal;
  const options = {
    appointment_id: "appointment-a",
    current_doctor_id: "doctor-a",
    schedule_revision: 3,
    scheduled_at: "2035-11-01T10:00:00+07:00",
    duration_minutes: 30,
    server_time: "2035-11-01T09:20:00+07:00",
    change_deadline: "2035-11-01T09:30:00+07:00",
    can_change: true,
    block_reason: null,
    doctors: [
      { doctor_id: "doctor-b", full_name: "Bác sĩ B", specialty: null },
    ],
  };
  const calls: { url: string; config?: AxiosRequestConfig }[] = [];
  const client = {
    get: async (url: string, config?: AxiosRequestConfig) => {
      calls.push({ url, config });
      return { data: options };
    },
  } as unknown as AxiosInstance;
  const response = await createAppointmentApi(client).getDoctorOptions(
    "appointment-a",
    signal,
  );
  assert.equal(response, options);
  assert.equal(response.schedule_revision, 3);
  assert.equal(response.doctors.length, 1);
  assert.deepEqual(calls, [
    { url: "/appointments/appointment-a/doctor-options", config: { signal } },
  ]);
});

test("đổi bác sĩ gửi revision và lý do, không gửi giờ khám hoặc trạng thái", async () => {
  const payload = {
    doctor_id: "doctor-b",
    expected_schedule_revision: 3,
    reason: "Bác sĩ cũ có việc đột xuất",
  };
  const calls: { url: string; body: unknown }[] = [];
  const updated = {
    id: "appointment-a",
    doctor_id: "doctor-b",
    schedule_revision: 4,
    status: "confirmed",
  };
  const client = {
    put: async (url: string, body: unknown) => {
      calls.push({ url, body });
      return { data: updated };
    },
  } as unknown as AxiosInstance;
  assert.equal(
    await createAppointmentApi(client).changeDoctor("appointment-a", payload),
    updated,
  );
  assert.deepEqual(calls, [
    { url: "/appointments/appointment-a/doctor", body: payload },
  ]);
  assert.equal(Object.hasOwn(payload, "scheduled_at"), false);
  assert.equal(Object.hasOwn(payload, "status"), false);
});

test("xung đột revision hoặc giờ bận giữ nguyên lỗi 409 để giao diện đọc lại hiện trạng", async () => {
  const conflict = Object.assign(new Error("Lịch đã thay đổi"), {
    response: { status: 409 },
  });
  const client = {
    put: async () => {
      throw conflict;
    },
  } as unknown as AxiosInstance;
  await assert.rejects(
    createAppointmentApi(client).changeDoctor("appointment-a", {
      doctor_id: "doctor-b",
      expected_schedule_revision: 3,
      reason: "Đổi người phụ trách",
    }),
    (error) => error === conflict,
  );
});
