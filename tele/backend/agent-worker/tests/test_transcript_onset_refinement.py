"""Onset metadata sau VAD xác nhận; không đổi audio hoặc số segment STT."""

import unittest
from unittest.mock import patch
import numpy as np
from test_transcript_timestamps import (
    agent,
    BoundaryVAD,
    EPOCH,
    RATE,
    Recognizer,
    silence,
    speech,
)


class DelayedBoundary(BoundaryVAD):
    def is_speech_detected(self):
        return self.start is not None and self.position - self.start >= RATE // 2

    @property
    def current_segment(self):
        value = super().current_segment
        if value.start >= 0:
            value.start += int(0.24 * RATE)
        return value

    @property
    def front(self):
        value = super().front
        from types import SimpleNamespace

        return SimpleNamespace(
            start=value.start + int(0.24 * RATE), samples=value.samples
        )


class AcousticOnsetTests(unittest.TestCase):
    def run_audio(self, audio, vad_type=DelayedBoundary):
        recognizer = Recognizer()
        with (
            patch.object(agent, "build_vad", side_effect=vad_type),
            patch.object(agent, "build_offline_recognizer", return_value=recognizer),
        ):
            p = agent.SpeakerPipeline("doctor", "synthetic-onset")
            result = []
            for offset in range(0, len(audio), 160):
                p.feed(
                    audio[offset : offset + 160], frame_start_ts=EPOCH + offset / RATE
                )
                result.extend(p.pop_finished_segments())
                if hasattr(p, "_onset_audio"):
                    self.assertLessEqual(len(p._onset_audio), RATE)
            result += p.finish()
            if hasattr(p, "_onset_audio"):
                self.assertLessEqual(len(p._onset_audio), RATE)
        return result, recognizer

    def test_vad_confirmed_speech_uses_sustained_acoustic_prefix(self):
        result, recognizer = self.run_audio(
            np.concatenate([silence(1), speech(1), silence(1)])
        )
        self.assertEqual(len(result), 1)
        self.assertAlmostEqual(result[0]["start_ts"], EPOCH + 1, delta=0.011)
        self.assertEqual(len(recognizer.audio[0]), RATE)

    def test_isolated_click_is_not_an_earlier_onset(self):
        lead = silence(1)
        lead[int(0.8 * RATE) : int(0.81 * RATE)] = 1
        # Double chỉ nhận phần thật; click được đưa vào lịch sử energy bằng
        # biên độ <.5, nhưng RMS vẫn cao hơn ngưỡng onset.
        lead[int(0.8 * RATE) : int(0.81 * RATE)] = 0.1
        result, _ = self.run_audio(
            np.concatenate([lead, speech(1), silence(1)]), BoundaryVAD
        )
        self.assertAlmostEqual(result[0]["start_ts"], EPOCH + 1, delta=0.011)

    def test_constant_background_is_not_speech_prefix(self):
        rng = np.random.default_rng(151)
        lead = rng.normal(0, 0.025, RATE).astype(np.float32)
        result, _ = self.run_audio(
            np.concatenate([lead, speech(1), silence(1)]), BoundaryVAD
        )
        self.assertAlmostEqual(result[0]["start_ts"], EPOCH + 1, delta=0.011)

    def test_energy_without_a_vad_segment_never_creates_transcript(self):
        result, recognizer = self.run_audio(np.full(2 * RATE, 0.1, np.float32))
        self.assertEqual(result, [])
        self.assertEqual(recognizer.audio, [])

    def test_an_unrelated_sound_before_a_silent_gap_is_not_the_onset(self):
        lead = silence(1)
        lead[int(0.8 * RATE) : int(0.85 * RATE)] = 0.1
        result, _ = self.run_audio(
            np.concatenate([lead, speech(1), silence(1)]), BoundaryVAD
        )
        self.assertAlmostEqual(result[0]["start_ts"], EPOCH + 1, delta=0.011)

    def test_refinement_never_crosses_a_stream_boundary(self):
        # Khởi đầu có speech nhưng VAD muộn hơn250ms: không bịa audio trước stream.
        result, _ = self.run_audio(np.concatenate([speech(1), silence(1)]))
        self.assertGreaterEqual(result[0]["start_ts"], EPOCH)
        self.assertLessEqual(result[0]["start_ts"], EPOCH + 0.011)
