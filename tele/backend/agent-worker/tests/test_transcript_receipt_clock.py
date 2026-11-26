"""Receipt UTC must remain current when wall and monotonic clocks diverge."""

import asyncio
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

import numpy as np

from test_transcript_audio_lifecycle import ControlledStream
from test_transcript_timestamps import (
    BoundaryVAD, EPOCH, Recognizer, SAMPLE_TOLERANCE, agent, silence, speech,
)


class ReceiptClockTests(unittest.IsolatedAsyncioTestCase):
    async def assert_receipt_clock_step(self, step):
        clock, utc_offset = [0.0], [0.0]
        stream = ControlledStream(clock)
        stream.add(np.concatenate([speech(1), silence(1)]))
        stream.items.put_nowait(lambda: utc_offset.__setitem__(0, step))
        stream.add(np.concatenate([speech(1), silence(1)]), start=2)
        stream.items.put_nowait(None)
        sent = []

        async def post(url, *, json, **kwargs):
            sent.append(json)
            return SimpleNamespace(raise_for_status=lambda: None)

        client = SimpleNamespace(post=AsyncMock(side_effect=post))
        with (
            patch.object(agent, "build_vad", side_effect=BoundaryVAD),
            patch.object(agent, "build_offline_recognizer", side_effect=Recognizer),
            patch.object(agent.rtc, "AudioStream", return_value=stream),
            patch.object(agent, "time", SimpleNamespace(
                time=lambda: EPOCH + utc_offset[0] + clock[0],
                monotonic=lambda: clock[0],
            )),
        ):
            await asyncio.wait_for(agent.handle_participant_audio(
                SimpleNamespace(), SimpleNamespace(identity="doctor:synthetic"),
                "synthetic-clock-room", client,
            ), 3)
        self.assertEqual(len(sent), 2, "clock changes must not lose or duplicate captured speech")
        for segment, onset in zip(sent, [EPOCH, EPOCH + step + 2]):
            self.assertLessEqual(abs(segment["start_ts"] - onset), SAMPLE_TOLERANCE)
        stream.aclose.assert_awaited_once()

    async def test_forward_utc_step_does_not_reuse_pre_suspend_epoch(self):
        await self.assert_receipt_clock_step(600)

    async def test_backward_utc_step_uses_current_frame_receipt_time(self):
        await self.assert_receipt_clock_step(-600)


class ClockDiscontinuityTests(unittest.TestCase):
    def test_backward_step_preserves_pending_speech_on_both_sides_once(self):
        recognizer = Recognizer()
        with patch.object(agent, "build_vad", side_effect=BoundaryVAD), patch.object(
            agent, "build_offline_recognizer", return_value=recognizer
        ):
            pipeline = agent.SpeakerPipeline("patient", "synthetic-clock-room")
            pipeline.feed(speech(1.01), frame_start_ts=EPOCH)
            self.assertEqual(pipeline.pop_finished_segments(), [])
            pipeline.feed(speech(1.01), frame_start_ts=EPOCH - 600)
            results = pipeline.pop_finished_segments() + pipeline.finish()
        self.assertEqual([s["start_ts"] for s in results], [EPOCH, EPOCH - 600])
        self.assertEqual([len(audio) for audio in recognizer.audio], [16160, 16160])
        self.assertEqual(pipeline.finish(), [])


if __name__ == "__main__":
    unittest.main()
