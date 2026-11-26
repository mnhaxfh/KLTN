"""Deterministic transport/concurrency tests; no LiveKit server is mocked as E2E."""

import asyncio
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

import numpy as np
import test_agent_worker as lifecycle

from test_transcript_timestamps import (
    BoundaryVAD, EPOCH, RATE, Recognizer, SAMPLE_TOLERANCE,
    agent, silence, speech,
)


class PipelineEdges(unittest.TestCase):
    def setUp(self):
        self.vad = BoundaryVAD()
        self.recognizer = Recognizer()
        self.enterContext(patch.object(agent, "build_vad", return_value=self.vad))
        self.enterContext(patch.object(agent, "build_offline_recognizer", return_value=self.recognizer))
        self.pipeline = agent.SpeakerPipeline("doctor", "synthetic-room")

    def test_gap_finalizes_pending_speech_without_losing_tail_or_replaying_it(self):
        self.pipeline.feed(speech(1.01), frame_start_ts=EPOCH)
        self.assertEqual(self.pipeline.pop_finished_segments(), [])
        self.pipeline.feed(speech(1.01), frame_start_ts=EPOCH + 181.01)
        segments = self.pipeline.pop_finished_segments() + self.pipeline.finish()
        self.assertEqual([s["start_ts"] for s in segments], [EPOCH, EPOCH + 181.01])
        self.assertEqual([len(a) for a in self.recognizer.audio], [16160, 16160])
        self.assertEqual(self.pipeline.finish(), [])

    def test_front_is_snapshotted_before_pop_invalidates_it(self):
        pop = self.vad.pop

        def invalidate():
            old = self.vad.front
            pop()
            old.start = -1
            old.samples[:] = 0

        self.vad.pop = invalidate
        self.pipeline.feed(np.concatenate([silence(1), speech(1), silence(1)]), frame_start_ts=EPOCH)
        self.assertEqual(self.pipeline.pop_finished_segments()[0]["start_ts"], EPOCH + 1)
        self.assertTrue(np.all(self.recognizer.audio[0] == 1))

    def test_filtered_text_does_not_move_the_next_segments_timestamp(self):
        create = self.recognizer.create_stream
        outputs = iter(["", "ok", "synthetic accepted utterance"])

        def stream():
            value = create()
            value.result.text = next(outputs)
            return value

        self.recognizer.create_stream = stream
        self.pipeline.feed(np.concatenate([
            speech(1), silence(1), speech(1), silence(1), speech(1), silence(1)
        ]), frame_start_ts=EPOCH)
        self.assertEqual([s["start_ts"] for s in self.pipeline.pop_finished_segments()], [EPOCH + 4])

    def test_silence_keeps_timeline_metadata_bounded(self):
        for frame in range(9_000):
            self.pipeline.feed(silence(0.02), frame_start_ts=EPOCH + frame / 50)
            self.assertEqual(self.pipeline.pop_finished_segments(), [])
        self.assertLessEqual(len(self.pipeline._spans), 1_501)
        self.assertEqual(len(self.pipeline._ready), 0)
        self.assertLess(len(self.pipeline._pending), 512)

    def test_resampling_and_stereo_use_mono_sample_positions(self):
        samples = np.concatenate([silence(1), speech(1), silence(1)])
        stereo = np.repeat((np.repeat(samples, 3) * 30_000).astype(np.int16), 2)
        segments = []
        for offset in range(0, len(stereo), 960 * 2):
            data = stereo[offset:offset + 960 * 2]
            frame = SimpleNamespace(data=data.tobytes(), sample_rate=48_000, num_channels=2)
            segments.extend(agent._process_audio_frame(
                self.pipeline, frame, EPOCH + offset / (48_000 * 2)
            ))
        self.assertEqual(len(segments), 1)
        self.assertLessEqual(abs(segments[0]["start_ts"] - (EPOCH + 1)), SAMPLE_TOLERANCE)

    def test_inbox_coalesces_boundaries_and_reports_overflow(self):
        inbox = agent._AudioInbox()
        for _ in range(10_000):
            inbox.boundary()
        self.assertEqual(inbox.queue.qsize(), 1)
        frame = SimpleNamespace(samples_per_channel=31 * RATE, sample_rate=RATE)
        self.assertFalse(inbox.put_frame(frame, EPOCH))
        self.assertTrue(inbox.overloaded)
        self.assertFalse(inbox.closed)
        self.assertEqual(inbox.buffered_seconds, 0)
        inbox.close()
        inbox.close()
        self.assertEqual(inbox.queue.qsize(), 2)


class ControlledStream:
    def __init__(self, clock):
        self.clock = clock
        self.items = asyncio.Queue()
        self.aclose = AsyncMock()
        self.received = 0
        self.eof = asyncio.Event()

    def add(self, samples, start=0):
        for offset in range(0, len(samples), 320):
            part = samples[offset:offset + 320]
            frame = SimpleNamespace(
                data=(part * 30_000).astype(np.int16).tobytes(),
                sample_rate=RATE, num_channels=1, samples_per_channel=len(part),
            )
            self.items.put_nowait((frame, start + (offset + len(part)) / RATE))

    def __aiter__(self):
        return self

    async def __anext__(self):
        item = await self.items.get()
        if item is None:
            self.eof.set()
            raise StopAsyncIteration
        if callable(item):
            item()
            return await self.__anext__()
        frame, end = item
        self.clock[0] = end
        self.received += 1
        return SimpleNamespace(frame=frame)


class AudioLifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.clock = [0.0]
        self.stream = ControlledStream(self.clock)
        self.recognizer = Recognizer()
        self.sent = []
        self.enterContext(patch.object(agent, "build_vad", side_effect=BoundaryVAD))
        self.enterContext(patch.object(agent, "build_offline_recognizer", return_value=self.recognizer))
        self.enterContext(patch.object(agent.rtc, "AudioStream", return_value=self.stream))
        self.enterContext(patch.object(agent, "time", SimpleNamespace(
            time=lambda: EPOCH + self.clock[0], monotonic=lambda: self.clock[0]
        )))

        async def post(url, *, json, **kwargs):
            self.sent.append(json)
            return SimpleNamespace(raise_for_status=lambda: None)

        self.client = SimpleNamespace(post=AsyncMock(side_effect=post))

    async def asyncTearDown(self):
        for segment in self.sent:
            self.assertLessEqual(segment["start_ts"], segment["end_ts"])

    def start(self, inbox=None):
        return asyncio.create_task(agent.handle_participant_audio(
            None, SimpleNamespace(identity="patient:synthetic"), "synthetic-room", self.client, inbox
        ))

    async def test_slow_decode_and_http_do_not_block_frame_timestamp_capture(self):
        started, release = threading.Event(), threading.Event()
        http_started, http_release = asyncio.Event(), asyncio.Event()

        def decode(stream):
            started.set()
            if not release.wait(5):
                raise TimeoutError("synthetic decoder gate")

        self.recognizer.decode_stream = decode
        post = self.client.post.side_effect

        async def delayed_post(*args, **kwargs):
            http_started.set()
            await http_release.wait()
            return await post(*args, **kwargs)

        self.client.post.side_effect = delayed_post
        self.stream.add(np.concatenate([silence(1), speech(1), silence(1)]))
        task = self.start()
        try:
            self.assertTrue(await asyncio.to_thread(started.wait, 3))
            self.stream.add(np.concatenate([speech(1), silence(1)]), start=183)
            self.stream.items.put_nowait(None)
            for _ in range(100):
                if self.stream.received == 250:
                    break
                await asyncio.sleep(0.01)
            self.assertEqual(self.stream.received, 250, "receiver must drain while STT waits")
            release.set()
            await asyncio.wait_for(http_started.wait(), 3)
            self.assertEqual(self.stream.received, 250)
            http_release.set()
            await asyncio.wait_for(task, 5)
            self.assertEqual(len(self.sent), 2)
            for result, expected in zip(self.sent, [EPOCH + 1, EPOCH + 183]):
                self.assertLessEqual(abs(result["start_ts"] - expected), SAMPLE_TOLERANCE)
        finally:
            release.set()
            http_release.set()
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    async def test_mute_control_keeps_pending_audio_and_new_stream_epoch(self):
        inbox = agent._AudioInbox()
        self.stream.add(speech(1.01))
        self.stream.items.put_nowait(inbox.boundary)
        self.stream.add(np.concatenate([speech(1.01), silence(1)]), start=181.01)
        self.stream.items.put_nowait(None)
        await asyncio.wait_for(self.start(inbox), 5)
        self.assertEqual(len(self.sent), 2)
        for result, expected in zip(self.sent, [EPOCH, EPOCH + 181.01]):
            self.assertLessEqual(abs(result["start_ts"] - expected), SAMPLE_TOLERANCE)
        self.assertEqual([len(a) for a in self.recognizer.audio], [16160, 16160])

    async def test_cancel_during_decode_drains_captured_segments_once(self):
        started, release = threading.Event(), threading.Event()

        def decode(stream):
            started.set()
            if not release.wait(5):
                raise TimeoutError("synthetic decoder gate")

        self.recognizer.decode_stream = decode
        self.stream.add(np.concatenate([speech(1), silence(1), speech(1)]))
        task = self.start()
        try:
            self.assertTrue(await asyncio.to_thread(started.wait, 3))
            task.cancel()
            await asyncio.sleep(0.02)
            self.assertFalse(task.done())
            release.set()
            with self.assertRaises(asyncio.CancelledError):
                await asyncio.wait_for(task, 5)
            self.assertEqual(len(self.sent), 2)
            self.stream.aclose.assert_awaited_once()
        finally:
            release.set()
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    async def test_mute_with_silent_frames_preserves_each_speech_segment_once(self):
        inbox = agent._AudioInbox()
        self.stream.add(speech(1.01))
        self.stream.items.put_nowait(inbox.boundary)
        self.stream.add(silence(2), start=1.01)
        self.stream.items.put_nowait(inbox.boundary)
        self.stream.add(np.concatenate([speech(1.01), silence(1)]), start=3.01)
        self.stream.items.put_nowait(None)
        await asyncio.wait_for(self.start(inbox), 5)
        self.assertEqual(len(self.sent), 2)
        for result, expected in zip(self.sent, [EPOCH, EPOCH + 3.01]):
            self.assertLessEqual(abs(result["start_ts"] - expected), SAMPLE_TOLERANCE)

    async def test_cancel_during_http_does_not_retry_an_inflight_segment(self):
        posting, release = asyncio.Event(), asyncio.Event()
        original = self.client.post.side_effect

        async def post(*args, **kwargs):
            posting.set()
            await release.wait()
            return await original(*args, **kwargs)

        self.client.post.side_effect = post
        self.stream.add(np.concatenate([speech(1), silence(1), speech(1)]))
        task = self.start()
        try:
            await asyncio.wait_for(posting.wait(), 3)
            task.cancel()
            await asyncio.sleep(0)
            release.set()
            with self.assertRaises(asyncio.CancelledError):
                await asyncio.wait_for(task, 5)
            self.assertEqual(self.client.post.await_count, 2)
            self.assertEqual(len(self.sent), 2)
        finally:
            release.set()
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    async def test_old_task_completion_keeps_replacement_inbox_for_mute_and_reconnect(self):
        ctx, handlers, callbacks, track, publication, participant = await lifecycle.AgentLifecycleTests.context(self)
        old_cleanup = asyncio.Event()
        inboxes = []

        async def consume(track, participant, room, client, inbox):
            index = len(inboxes)
            inboxes.append(inbox)
            try:
                await asyncio.Event().wait()
            finally:
                if index == 0:
                    await old_cleanup.wait()

        client = SimpleNamespace(aclose=AsyncMock())
        with patch.object(agent, "handle_participant_audio", side_effect=consume), patch.object(
            agent.httpx, "AsyncClient", return_value=client
        ):
            await agent.entrypoint(ctx)
            await asyncio.sleep(0)
            handlers["track_unsubscribed"](track, publication, participant)
            await asyncio.sleep(0)
            handlers["track_subscribed"](track, publication, participant)
            await asyncio.sleep(0)
            self.assertEqual(len(inboxes), 2)
            old_cleanup.set()
            await asyncio.sleep(0)
            await asyncio.sleep(0)
            handlers["track_muted"](participant, publication)
            handlers["reconnecting"]()
            self.assertEqual(inboxes[1].queue.qsize(), 1)
            await callbacks[0]()
            client.aclose.assert_awaited_once()

    async def assert_resume_does_not_cut_received_speech(self, stop_event, resume_event):
        ctx, handlers, callbacks, track, publication, participant = await lifecycle.AgentLifecycleTests.context(self)
        self.client.aclose = AsyncMock()

        def emit(name):
            callback = handlers.get(name)
            if callback is not None:
                if name.startswith("track_"):
                    callback(participant, publication)
                else:
                    callback()

        self.stream.add(speech(1))
        self.stream.items.put_nowait(lambda: emit(stop_event))
        self.stream.add(silence(1), start=1)
        # PCM may arrive before the independent room-event queue resumes.
        self.stream.add(speech(0.1), start=2)
        self.stream.items.put_nowait(lambda: emit(resume_event))
        self.stream.add(np.concatenate([speech(0.9), silence(1)]), start=2.1)
        self.stream.items.put_nowait(None)
        with patch.object(agent.httpx, "AsyncClient", return_value=self.client):
            await agent.entrypoint(ctx)
            await asyncio.wait_for(self.stream.eof.wait(), 3)
            await callbacks[0]()
        self.assertEqual(len(self.sent), 2, "resume must not split or discard the new speech prefix")
        self.assertEqual([len(a) for a in self.recognizer.audio], [16000, 16000])
        for result, expected in zip(self.sent, [EPOCH, EPOCH + 2]):
            self.assertLessEqual(abs(result["start_ts"] - expected), SAMPLE_TOLERANCE)

    async def test_resume_unmute_event_after_audio_does_not_split_speech(self):
        await self.assert_resume_does_not_cut_received_speech("track_muted", "track_unmuted")

    async def test_resume_reconnected_event_after_audio_does_not_split_speech(self):
        await self.assert_resume_does_not_cut_received_speech("reconnecting", "reconnected")


if __name__ == "__main__":
    unittest.main()
