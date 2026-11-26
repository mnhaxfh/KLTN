import assert from 'node:assert/strict';
import test from 'node:test';
import type { AxiosInstance } from 'axios';
import { createTranscriptApi } from '../src/transcriptApi.ts';

test('transcript-view gửi signal/room và kiểm tra binding; endpoint cũ vẫn giữ mảng', async () => {
  const calls: unknown[] = [], signal = new AbortController().signal;
  const payload = { appointment_id: 'appointment-a', room_name: 'room-a', segments: [], gaps: [] };
  const api = { get: async (url: string, options: unknown) => { calls.push([url, options]); return { data: url.endsWith('/transcript') ? [] : payload }; } } as unknown as AxiosInstance;
  const client = createTranscriptApi(api);
  assert.equal(await client.getView('appointment-a', signal, 'room-a'), payload);
  assert.deepEqual(calls[0], ['/calls/appointment-a/transcript-view', { signal, params: { room_name: 'room-a' } }]);
  assert.deepEqual(await client.getTranscript('appointment-a'), []);
});

for (const data of [[], { appointment_id: 'other', room_name: null, segments: [], gaps: [] },
  { appointment_id: 'appointment-a', room_name: 'old-room', segments: [], gaps: [] },
  { appointment_id: 'appointment-a', room_name: null, segments: [] }]) {
  test('không giả định transcript đầy đủ khi response sai binding/thiếu metadata ' + JSON.stringify(data), async () => {
    const api = { get: async () => ({ data }) } as unknown as AxiosInstance;
    await assert.rejects(createTranscriptApi(api).getView('appointment-a'));
  });
}
