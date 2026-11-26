"""Quá tải có giới hạn phải cho phép nói tiếp trên publication đang dùng."""
import asyncio
import threading
import unittest
import httpx
from types import SimpleNamespace

import numpy as np
import test_transcript_audio_lifecycle as audio
from test_transcript_timestamps import EPOCH, RATE, agent, silence, speech


class BackpressureTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        await audio.AudioLifecycleTests.asyncSetUp(self)
        self.gaps = []
        original = self.client.post.side_effect

        async def post(url, **kwargs):
            if url.endswith('/transcript-gaps'):
                self.gaps.append(dict(kwargs['json']))
                return SimpleNamespace(raise_for_status=lambda: None)
            return await original(url, **kwargs)

        self.client.post.side_effect = post

    asyncTearDown = audio.AudioLifecycleTests.asyncTearDown
    start = audio.AudioLifecycleTests.start

    async def assert_recovery(self, blocked_stage):
        started, release = threading.Event(), threading.Event()
        loop = asyncio.get_running_loop()
        decoded = 0

        def decode(value):
            nonlocal decoded
            decoded += 1
            if decoded == 1:
                loop.call_soon_threadsafe(started.set)
                if not release.wait(10):
                    raise TimeoutError("decoder test gate")

        if blocked_stage == 'decode':
            self.recognizer.decode_stream = decode
        else:
            post = self.client.post.side_effect
            blocked = False

            async def gated_post(url, **kwargs):
                nonlocal blocked
                if url.endswith('/transcript-segments') and not blocked:
                    blocked = True
                    started.set()
                    await asyncio.to_thread(release.wait, 10)
                return await post(url, **kwargs)

            self.client.post.side_effect = gated_post
        self.stream.add(np.concatenate([speech(1), silence(1)]))
        inbox = agent._AudioInbox()
        task = self.start(inbox)
        try:
            self.assertTrue(await asyncio.to_thread(started.wait, 3))
            self.stream.add(silence(31), start=2)
            async with asyncio.timeout(5):
                while self.stream.received < 1650 and not inbox.closed:
                    await asyncio.sleep(0.001)
            release.set()
            async with asyncio.timeout(10):
                while inbox.buffered_seconds > 0 and not task.done():
                    await asyncio.sleep(0.001)
            self.assertFalse(task.done(), "overflow must not end a subscribed handler")
            self.stream.add(np.concatenate([speech(1), silence(1)]), start=40)
            self.stream.items.put_nowait(None)
            await asyncio.wait_for(task, 10)
            self.assertEqual(len(self.sent), 2)
            self.assertAlmostEqual(self.sent[-1]["start_ts"], EPOCH + 40, places=4)
            self.assertTrue(self.gaps[-1]['recovered'])
            self.assertGreater(self.gaps[-1]['dropped_frames'], 0)
            self.assertEqual(len({g['event_id'] for g in self.gaps}), 1)
            self.assertLessEqual(inbox.peak_buffered_ns, 30_000_000_000)
            self.stream.aclose.assert_awaited_once()
        finally:
            release.set()
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def test_speech_resumes_after_decoder_backlog_without_resubscribe(self):
        await self.assert_recovery('decode')

    async def test_speech_resumes_after_http_backlog_without_resubscribe(self):
        await self.assert_recovery('http')

    def test_10ms_frames_fill_exactly_30_seconds_before_backpressure(self):
        inbox = agent._AudioInbox()
        frame = SimpleNamespace(samples_per_channel=160, sample_rate=RATE)
        for index in range(3000):
            self.assertTrue(inbox.put_frame(frame, EPOCH + index / 100))
        self.assertEqual(inbox.buffered_seconds, 30)
        self.assertFalse(inbox.put_frame(frame, EPOCH + 30))
        self.assertEqual(inbox.buffered_seconds, 30)
        self.assertFalse(inbox.closed)

    def test_sustained_overload_keeps_one_summary_and_bounded_markers(self):
        inbox = agent._AudioInbox()
        frame = SimpleNamespace(samples_per_channel=320, sample_rate=RATE)
        for index in range(11000):
            inbox.put_frame(frame, EPOCH + index / 50)
        self.assertEqual(inbox.buffered_seconds, 30)
        self.assertEqual(inbox.queue.qsize(), 1501)
        self.assertEqual(inbox.gap['gap_count'], 1)
        self.assertEqual(inbox.gap['dropped_frames'], 9500)
        self.assertFalse(inbox.gap['recovered'])
        inbox.close()
        before = dict(inbox.gap)
        self.assertFalse(inbox.put_frame(frame, EPOCH + 500))
        self.assertEqual(inbox.gap, before)

    def test_hysteresis_preserves_gap_boundary_and_counts_repeated_episodes(self):
        inbox = agent._AudioInbox()
        frame = SimpleNamespace(samples_per_channel=RATE, sample_rate=RATE)
        for index in range(31):
            inbox.put_frame(frame, EPOCH + index)
        for _ in range(14):
            _, _, duration = inbox.queue.get_nowait()
            inbox.buffered_ns -= duration
        self.assertFalse(inbox.put_frame(frame, EPOCH + 31))
        _, _, duration = inbox.queue.get_nowait()
        inbox.buffered_ns -= duration
        self.assertTrue(inbox.put_frame(frame, EPOCH + 32))
        self.assertTrue(inbox.gap['recovered'])
        self.assertEqual(inbox.gap['gap_count'], 1)
        for index in range(16):
            inbox.put_frame(frame, EPOCH + 33 + index)
        self.assertEqual(inbox.gap['gap_count'], 2)
        self.assertFalse(inbox.gap['recovered'])

    async def test_metadata_retry_coalesces_latest_version_without_replaying_audio(self):
        inbox = agent._AudioInbox()
        frame = SimpleNamespace(samples_per_channel=31 * RATE, sample_rate=RATE)
        inbox.put_frame(frame, EPOCH)
        entered, release = asyncio.Event(), asyncio.Event()
        requests = []

        async def post(url, **kwargs):
            requests.append((url, dict(kwargs['json'])))
            if len(requests) == 1:
                entered.set()
                await release.wait()
                raise httpx.ConnectTimeout('synthetic metadata failure')
            return SimpleNamespace(raise_for_status=lambda: None)

        reporter = agent._GapReporter(SimpleNamespace(post=post), inbox, 'synthetic-room', 'patient')
        await asyncio.wait_for(entered.wait(), 3)
        self.assertTrue(inbox.put_frame(SimpleNamespace(samples_per_channel=320, sample_rate=RATE), EPOCH + 32))
        final = asyncio.create_task(reporter.close())
        release.set()
        await asyncio.wait_for(final, 3)
        self.assertEqual(len(requests), 2)
        self.assertTrue(all(url.endswith('/transcript-gaps') for url, _ in requests))
        self.assertEqual(requests[0][1]['event_id'], requests[1][1]['event_id'])
        self.assertGreater(requests[1][1]['version'], requests[0][1]['version'])
        self.assertTrue(requests[1][1]['recovered'])

    async def test_shutdown_bounds_failed_metadata_retries_and_owns_reporter(self):
        inbox = agent._AudioInbox()
        inbox.put_frame(SimpleNamespace(samples_per_channel=31 * RATE, sample_rate=RATE), EPOCH)
        calls = []
        async def post(url, **kwargs):
            calls.append(url)
            raise httpx.ConnectTimeout('synthetic failure')
        reporter = agent._GapReporter(SimpleNamespace(post=post), inbox, 'synthetic-room', 'doctor')
        await asyncio.wait_for(reporter.close(), 3)
        # Có thể một request đã thất bại trước khi close được schedule; sau đó
        # tối đa hai lượt kết thúc, không retry vô hạn khi backend mất kết nối.
        self.assertGreaterEqual(len(calls), 2)
        self.assertLessEqual(len(calls), 3)
        self.assertTrue(reporter.task.done())
