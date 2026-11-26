import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyScheduleDraft,
  partitionScheduleCsv,
  scheduleDraftReducer as reduce,
} from "../src/lib/scheduleDraft.ts";

const a = { doctor_id: "a", full_name: "Bác sĩ An" };
const b = { doctor_id: "b", full_name: "Bác sĩ Bình" };
const initial = () =>
  reduce(emptyScheduleDraft("u:2035-11"), {
    type: "reconcile",
    scope: "u:2035-11",
    doctors: [a, b],
    loaded: { a: [2], b: [3] },
  });

test("khóa bác sĩ B không xóa nháp bác sĩ A", () => {
  let state = reduce(initial(), {
    type: "edit",
    scope: "u:2035-11",
    id: "a",
    day: 4,
    assign: true,
  });
  state = reduce(state, {
    type: "reconcile",
    scope: state.scope,
    doctors: [a],
    loaded: { a: [2] },
  });
  assert.deepEqual(state.entries.a.pending, [2, 4]);
  assert.equal(state.entries.b, undefined);
});
test("nháp bị loại được giữ để xem/bỏ, mở khóa không tự áp dụng lại", () => {
  let state = reduce(initial(), {
    type: "edit",
    scope: "u:2035-11",
    id: "b",
    day: 5,
    assign: true,
  });
  state = reduce(state, {
    type: "reconcile",
    scope: state.scope,
    doctors: [a],
    loaded: {},
  });
  assert.deepEqual(state.detached.b.pending, [3, 5]);
  state = reduce(state, {
    type: "reconcile",
    scope: state.scope,
    doctors: [a, b],
    loaded: { b: [3] },
  });
  assert.deepEqual(state.entries.b.pending, [3]);
  assert.deepEqual(state.detached.b.pending, [3, 5]);
  state = reduce(state, { type: "discard", scope: state.scope, id: "b" });
  assert.equal(state.detached.b, undefined);
});
test("lỗi tải không được coi như lịch rỗng hoặc tạo entry chưa tải", () => {
  const state = reduce(initial(), {
    type: "reconcile",
    scope: "u:2035-11",
    doctors: [a, b, { doctor_id: "c", full_name: "Chưa tải" }],
    loaded: {},
  });
  assert.deepEqual(state.entries.b.pending, [3]);
  assert.equal(state.entries.c, undefined);
});
test("refresh giữ thao tác của người dùng và nhận thay đổi ngoài tab", () => {
  let state = reduce(initial(), {
    type: "edit",
    scope: "u:2035-11",
    id: "a",
    day: 4,
    assign: true,
  });
  state = reduce(state, {
    type: "edit",
    scope: state.scope,
    id: "a",
    day: 2,
    assign: false,
  });
  state = reduce(state, {
    type: "reconcile",
    scope: state.scope,
    doctors: [a, b],
    loaded: { a: [2, 6], b: [3] },
  });
  assert.deepEqual(state.entries.a.baseline, [2, 6]);
  assert.deepEqual(state.entries.a.pending, [4, 6]);
});
test("kết quả đến muộn không áp dụng sang tháng hoặc danh tính mới", () => {
  const state = reduce(initial(), {
    type: "reconcile",
    scope: "v:2035-12",
    doctors: [a],
    loaded: { a: [8] },
  });
  assert.equal(
    reduce(state, {
      type: "saved",
      scope: "u:2035-11",
      results: [
        { doctorId: "a", result: { added: [4], removed: [], failed: [] } },
      ],
    }),
    state,
  );
  assert.deepEqual(state.entries.a.pending, [8]);
  assert.deepEqual(state.detached, {});
});
test("chỉ xác nhận ngày thực sự lưu, ngày lỗi vẫn là nháp", () => {
  let state = reduce(initial(), {
    type: "edit",
    scope: "u:2035-11",
    id: "a",
    day: 4,
    assign: true,
  });
  state = reduce(state, {
    type: "edit",
    scope: state.scope,
    id: "a",
    day: 5,
    assign: true,
  });
  state = reduce(state, {
    type: "saved",
    scope: state.scope,
    results: [
      {
        doctorId: "a",
        result: {
          added: [4],
          removed: [],
          failed: [{ day: 5, reason: "Có bệnh nhân" }],
        },
      },
    ],
  });
  assert.deepEqual(state.entries.a.baseline, [2, 4]);
  assert.deepEqual(state.entries.a.pending, [2, 4, 5]);
});
test("CSV giữ ID ban đầu; loại người bị khóa và lịch chưa tải", () => {
  const rows = [
    { doctorId: "a", day: 4 },
    { doctorId: "b", day: 5 },
    { doctorId: "c", day: 6 },
  ];
  const result = partitionScheduleCsv(
    rows,
    [a, { doctor_id: "c", full_name: b.full_name }],
    new Set(["a"]),
  );
  assert.deepEqual(result.matched, [rows[0]]);
  assert.deepEqual(result.blocked, rows.slice(1));
});
test("CSV ghi đè chỉ người đã có baseline, không làm rỗng người khác", () => {
  const state = reduce(initial(), {
    type: "csv",
    scope: "u:2035-11",
    mode: "overwrite",
    matched: [
      { doctorId: "a", day: 8 },
      { doctorId: "c", day: 9 },
    ],
  });
  assert.deepEqual(state.entries.a.pending, [8]);
  assert.deepEqual(state.entries.b.pending, [3]);
  assert.equal(state.entries.c, undefined);
});
test("kết quả lưu đến sau đối soát vẫn xác nhận phần đã ghi mà không hồi sinh bác sĩ bị loại", () => {
  let state = reduce(initial(), {
    type: "edit",
    scope: "u:2035-11",
    id: "b",
    day: 5,
    assign: true,
  });
  state = reduce(state, {
    type: "reconcile",
    scope: state.scope,
    doctors: [a],
    loaded: {},
  });
  state = reduce(state, {
    type: "saved",
    scope: state.scope,
    results: [
      { doctorId: "b", result: { added: [5], removed: [], failed: [] } },
    ],
  });
  assert.equal(state.entries.b, undefined);
  assert.equal(state.detached.b, undefined);
});
