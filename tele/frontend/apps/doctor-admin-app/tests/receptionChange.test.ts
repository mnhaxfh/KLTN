import { test } from "node:test";
import assert from "node:assert/strict";
import type { ChangeRequest, ChangeProposal } from "@app/api-client";
import {
  canHandleRequest,
  phoneDecisionValid,
  proposalCanDecide,
  adjustmentChoices,
} from "../src/lib/receptionChange.ts";

test("Hai chế độ tách theo thời điểm thực, giữ giờ không chọn lại bác sĩ cũ", () => {
  const options = [
    { doctor_id: "a", scheduled_at: "2026-11-15T08:00:00Z" },
    { doctor_id: "b", scheduled_at: "2026-11-15T15:00:00+07:00" },
    { doctor_id: "a", scheduled_at: "2026-11-15T09:00:00Z" },
    { doctor_id: "b", scheduled_at: "2026-11-15T09:00:00Z" },
    { doctor_id: "b", scheduled_at: "invalid" },
  ] as import('@app/api-client').ProposalOption[];
  assert.deepEqual(adjustmentChoices(options, "doctor", options[0]!.scheduled_at, "a"), [options[1]]);
  assert.deepEqual(adjustmentChoices(options, "time", options[0]!.scheduled_at, "a"), [options[2], options[3]]);
  assert.deepEqual(adjustmentChoices([], "doctor", options[0]!.scheduled_at, "a"), []);
});

test("Lễ tân không xử lý thay chủ nhận hoặc yêu cầu cũ", () => {
  const r = {
    is_current: true,
    status: "open",
    received_by_id: null,
  } as ChangeRequest;
  assert.equal(canHandleRequest(r, "a"), true);
  assert.equal(
    canHandleRequest({ ...r, status: "in_progress", received_by_id: "a" }, "a"),
    true,
  );
  assert.equal(canHandleRequest({ ...r, received_by_id: "b" }, "a"), false);
  assert.equal(canHandleRequest({ ...r, is_current: false }, "a"), false);
  assert.equal(canHandleRequest({ ...r, status: "resolved" }, "a"), false);
});
test("Ghi nhận điện thoại cần số hồ sơ khớp, trao đổi thật và ghi chú", () => {
  assert.equal(
    phoneDecisionValid("0912345678", "+84 912 345 678", true, "Đã trao đổi"),
    true,
  );
  for (const args of [
    [null, "0912345678", true, "Ghi chú"],
    ["0912345678", "0987654321", true, "Ghi chú"],
    ["0912345678", "0912345678", false, "Ghi chú"],
    ["0912345678", "0912345678", true, "   "],
    ["0912345678", "abc0912345678", true, "Ghi chú"],
  ] as const)
    assert.equal(phoneDecisionValid(...args), false);
});
test("Dùng hạn máy chủ, chặn bản hết hạn hoặc đã thay thế", () => {
  const p = {
    status: "awaiting_patient",
    expires_at: "2035-11-02T09:30:00+07:00",
  } as ChangeProposal;
  const cutoff = Date.parse(p.expires_at);
  assert.equal(proposalCanDecide(p, cutoff), true);
  assert.equal(proposalCanDecide(p, cutoff + 1), false);
  for (const status of [
    "applied",
    "expired",
    "withdrawn",
    "superseded",
    "rejected",
    "unavailable",
  ] as const)
    assert.equal(proposalCanDecide({ ...p, status }, cutoff - 1000), false);
});
