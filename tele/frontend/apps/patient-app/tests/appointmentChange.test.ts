import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  AppointmentOut,
  ChangeProposal,
  ChangeRequest,
} from "@app/api-client";
import {
  canPatientDecide,
  patientDecisionError,
  patientChangeLabel,
  validAppointmentId,
  appointmentNotificationTarget,
} from "../src/lib/appointmentChange.ts";

const id = "11111111-2222-4333-8444-555555555555";
const a = { id, status: "confirmed", schedule_revision: 3 } as AppointmentOut;
const r = {
  id: "request",
  appointment_id: id,
  status: "in_progress",
  is_current: true,
} as ChangeRequest;
const p = {
  id: "proposal",
  request_id: "request",
  appointment_id: id,
  schedule_revision: 3,
  status: "awaiting_patient",
  expires_at: "2035-11-02T09:30:00+07:00",
} as ChangeProposal;
const cutoff = Date.parse(p.expires_at);

test("Phản hồi đúng lịch/request/revision và hạn máy chủ; chặn phương án cũ", () => {
  assert.equal(canPatientDecide(a, r, p, cutoff), true);
  assert.equal(canPatientDecide(a, r, p, cutoff + 1), false);
  assert.equal(canPatientDecide(a, r, p, NaN), false);
  for (const status of ["cancelled", "completed", "no_show", "pending"])
    assert.equal(canPatientDecide({ ...a, status }, r, p, cutoff), false);
  assert.equal(
    canPatientDecide({ ...a, schedule_revision: 4 }, r, p, cutoff),
    false,
  );
  assert.equal(
    canPatientDecide(a, { ...r, is_current: false }, p, cutoff),
    false,
  );
  assert.equal(
    canPatientDecide(a, { ...r, appointment_id: "other" }, p, cutoff),
    false,
  );
  assert.equal(
    canPatientDecide(a, r, { ...p, request_id: "other" }, cutoff),
    false,
  );
  for (const status of [
    "applied",
    "rejected",
    "expired",
    "withdrawn",
    "superseded",
    "unavailable",
  ] as const)
    assert.equal(canPatientDecide(a, r, { ...p, status }, cutoff), false);
});
test("Thông báo chỉ mở mã lịch hợp lệ trong route của bệnh nhân", () => {
  assert.equal(
    appointmentNotificationTarget({
      type: "APPOINTMENT",
      data: { appointment_id: id, action: "change_proposed" },
    }),
    `/appointments?appointment_id=${id}`,
  );
  for (const value of [
    "https://example.test",
    "../call",
    "javascript:alert(1)",
    "//example.test",
    "",
  ]) {
    assert.equal(validAppointmentId(value), false);
    assert.equal(
      appointmentNotificationTarget({
        type: "APPOINTMENT",
        data: { appointment_id: value, action: "change_proposed" },
      }),
      "/appointments",
    );
  }
  assert.equal(
    appointmentNotificationTarget({
      type: "APPOINTMENT",
      data: { appointment_id: id, action: "created" },
    }),
    "/appointments",
  );
  assert.equal(
    appointmentNotificationTarget({
      type: "CHAT",
      data: { appointment_id: id },
    }),
    null,
  );
});
test("Nhãn thẻ lịch giữ dấu vết phương án/biên nhận sau khi yêu cầu đã kết thúc", () => {
  assert.equal(patientChangeLabel(a), "");
  assert.equal(
    patientChangeLabel({
      ...a,
      active_change_request: {
        id: "new-request",
        kind: "reschedule",
        status: "open",
        version: 0,
      },
      latest_change_proposal: {
        id: p.id,
        request_id: "old-request",
        status: "applied",
        expires_at: p.expires_at,
      },
    }),
    "Đang có đề nghị điều chỉnh",
  );
  assert.equal(
    patientChangeLabel({
      ...a,
      active_change_request: {
        id: "r",
        kind: "cancel",
        status: "open",
        version: 0,
      },
    }),
    "Đang có đề nghị điều chỉnh",
  );
  assert.equal(
    patientChangeLabel({
      ...a,
      latest_change_proposal: {
        id: p.id,
        request_id: r.id,
        status: "applied",
        expires_at: p.expires_at,
      },
    }),
    "Đã áp dụng",
  );
});
test("Mất phản hồi giữ thao tác, xung đột đã rõ kết quả thì tải lại; không lộ payload lỗi", () => {
  assert.equal(patientDecisionError(new Error("mất mạng")).uncertain, true);
  assert.equal(
    patientDecisionError({ response: { status: 503 } }).uncertain,
    true,
  );
  assert.equal(
    patientDecisionError({
      response: { status: 409, data: { detail: "Đã được xử lý" } },
    }).uncertain,
    false,
  );
  assert.equal(
    patientDecisionError({
      response: { status: 422, data: { detail: [{ input: "PRIVATE" }] } },
    }).message.includes("PRIVATE"),
    false,
  );
});
