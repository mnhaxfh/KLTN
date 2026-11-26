"""A repeated cancellation must not orphan the serial audio consumer."""

import asyncio
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

import numpy as np

import test_agent_worker as lifecycle
from test_transcript_audio_lifecycle import ControlledStream
from test_transcript_timestamps import BoundaryVAD, EPOCH, Recognizer, agent, silence, speech


class RepeatedCancellationTests(unittest.IsolatedAsyncioTestCase):
    async def assert_captured_audio_drains_after_repeated_cancel(self, blocked_stage):
        clock = [0.0]
        stream = ControlledStream(clock)
        recognizer = Recognizer()
        stage_started = asyncio.Event()
        http_release = asyncio.Event()
        decode_release = threading.Event()
        receiver_closed = asyncio.Event()
        loop = asyncio.get_running_loop()
        sent = []
        client_closed = False
        tasks_before = set(asyncio.all_tasks())
        outer = None
        shutdown_task = None

        class ObservedInbox(agent._AudioInbox):
            def close(self):
                super().close()
                receiver_closed.set()

        if blocked_stage == "decode":
            def decode(value):
                loop.call_soon_threadsafe(stage_started.set)
                if not decode_release.wait(5):
                    raise TimeoutError("synthetic decoder gate")
            recognizer.decode_stream = decode

        async def post(url, *, json, **kwargs):
            if blocked_stage == "http":
                stage_started.set()
                await http_release.wait()
            if client_closed:
                raise RuntimeError("synthetic client closed before drain")
            sent.append(json)
            return SimpleNamespace(raise_for_status=lambda: None)

        async def close_client():
            nonlocal client_closed
            client_closed = True

        client = SimpleNamespace(post=AsyncMock(side_effect=post), aclose=AsyncMock(side_effect=close_client))
        ctx, _, callbacks, *_ = await lifecycle.AgentLifecycleTests.context(self)
        stream.add(np.concatenate([speech(1), silence(1), speech(1)]))
        # Keep the receiver waiting for more frames: cancellation supplies EOF.
        with (
            patch.object(agent, "build_vad", side_effect=BoundaryVAD),
            patch.object(agent, "build_offline_recognizer", return_value=recognizer),
            patch.object(agent, "_AudioInbox", ObservedInbox),
            patch.object(agent.rtc, "AudioStream", return_value=stream),
            patch.object(agent.httpx, "AsyncClient", return_value=client),
            patch.object(agent, "time", SimpleNamespace(
                time=lambda: EPOCH + clock[0], monotonic=lambda: clock[0]
            )),
        ):
            try:
                await agent.entrypoint(ctx)
                await asyncio.wait_for(stage_started.wait(), 3)
                outer = next(t for t in asyncio.all_tasks() - tasks_before
                             if t.get_coro().__qualname__ == "handle_participant_audio")
                outer.cancel()
                await asyncio.wait_for(receiver_closed.wait(), 3)
                outer.cancel()
                shutdown_task = asyncio.create_task(callbacks[0]())

                # This is a bounded negative assertion, not a timing repair:
                # an unfinished decoder/HTTP gate must keep shutdown pending.
                done, _ = await asyncio.wait({shutdown_task}, timeout=0.05)
                self.assertFalse(done, "shutdown returned with a captured segment still blocked")
                stream.aclose.assert_not_awaited()
                client.aclose.assert_not_awaited()

                decode_release.set()
                http_release.set()
                await asyncio.wait_for(shutdown_task, 3)
                self.assertEqual(len(sent), 2)
                self.assertEqual([len(a) for a in recognizer.audio], [16000, 16000])
                stream.aclose.assert_awaited_once()
                client.aclose.assert_awaited_once()
                orphaned = [t for t in asyncio.all_tasks() - tasks_before
                            if not t.done() and "handle_participant_audio.<locals>" in t.get_coro().__qualname__]
                self.assertEqual(orphaned, [], "a pipeline child survived its owner shutdown")
            finally:
                # Always open the gates before cleaning up a failing RED test.
                decode_release.set()
                http_release.set()
                if outer is not None and not outer.done() and not outer.cancelling():
                    outer.cancel()
                if callbacks and shutdown_task is None:
                    shutdown_task = asyncio.create_task(callbacks[0]())
                if shutdown_task is not None:
                    await asyncio.wait_for(asyncio.gather(shutdown_task, return_exceptions=True), 3)
                children = [t for t in asyncio.all_tasks() - tasks_before
                            if not t.done() and "handle_participant_audio.<locals>" in t.get_coro().__qualname__]
                if children:
                    await asyncio.wait_for(asyncio.gather(*children, return_exceptions=True), 3)

    async def test_second_cancel_during_decode_keeps_consumer_owned_until_drained(self):
        await self.assert_captured_audio_drains_after_repeated_cancel("decode")

    async def test_second_cancel_during_http_keeps_client_open_until_drained(self):
        await self.assert_captured_audio_drains_after_repeated_cancel("http")


if __name__ == "__main__":
    unittest.main()
