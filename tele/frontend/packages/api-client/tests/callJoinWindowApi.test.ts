import assert from "node:assert/strict";
import test from "node:test";
import type { AxiosInstance, AxiosRequestConfig } from "axios";
import { createVideoApi } from "../src/videoApi.ts";
import type { RoomStatus } from "../src/videoApi.ts";

test("đọc trạng thái phòng giữ mốc mở từ máy chủ và tín hiệu hủy", async () => {
  const response: RoomStatus = {
    room_name: null, call_state: "not_started", started_at: null,
    ended_at: null, end_reason: null, can_join: false,
    join_block_reason: "Phòng chưa mở", join_too_early: true,
    join_opens_at: "2035-11-01T09:50:00+07:00",
    server_time: "2035-11-01T09:49:59+07:00",
    attendance_deadline: "2035-11-01T10:40:00+07:00", schedule_revision: 4,
  };
  const signal = new AbortController().signal;
  const calls: { url: string; config?: AxiosRequestConfig }[] = [];
  const client = {
    get: async (url: string, config?: AxiosRequestConfig) => {
      calls.push({ url, config });
      return { data: response };
    },
  } as unknown as AxiosInstance;
  const result = await createVideoApi(client).getRoomStatus("appointment-a", signal);
  assert.equal(result, response);
  assert.equal(result.can_join, false);
  assert.deepEqual(calls, [{ url: "/video/room/appointment-a", config: { signal } }]);
});

test("xin tham gia chỉ gửi ID lịch, không cho client truyền giờ hoặc quyền mở phòng", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const response = { room_name: "room-a", livekit_url: "ws://local-test", token: "test-token" };
  const client = {
    post: async (url: string, body: unknown) => {
      calls.push({ url, body });
      return { data: response };
    },
  } as unknown as AxiosInstance;
  assert.equal(await createVideoApi(client).join("appointment-a"), response);
  assert.deepEqual(calls, [{ url: "/video/join", body: { appointment_id: "appointment-a" } }]);
});

test("lỗi tham gia sớm 409 được giữ nguyên để giao diện đọc lại policy", async () => {
  const denied = Object.assign(new Error("Phòng chưa mở"), {
    response: { status: 409, data: { detail: "Chỉ được tham gia từ 10 phút trước giờ khám" } },
  });
  const client = { post: async () => { throw denied; } } as unknown as AxiosInstance;
  await assert.rejects(createVideoApi(client).join("appointment-a"), (error) => error === denied);
});
