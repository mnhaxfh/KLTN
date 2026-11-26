"""Opt-in real Silero + Zipformer tests using an external synthetic TTS WAV.

TRANSCRIPT_TEST_SPEECH_WAV must contain synthetic speech only. Model weights,
audio and operational evidence stay outside Git. These tests do not replace
LiveKit/HTTP/browser E2E verification.
"""

import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import wave

import numpy as np

from test_transcript_timestamps import EPOCH, RATE, agent, silence


WAV = os.getenv("TRANSCRIPT_TEST_SPEECH_WAV", "")
MODELS = os.getenv("TRANSCRIPT_TEST_MODEL_DIR", "")
VAD_MODEL = os.getenv("TRANSCRIPT_TEST_VAD_MODEL", "")


@unittest.skipUnless(
    WAV and MODELS and VAD_MODEL,
    "Requires external synthetic speech and real Silero/Zipformer model paths",
)
class RealVadRecognizerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        for filename in [WAV, VAD_MODEL, str(Path(MODELS) / "tokens.txt")]:
            if not Path(filename).is_file():
                raise RuntimeError("Required real-model test asset is unavailable")
        with wave.open(WAV) as reader:
            if reader.getnchannels() != 1 or reader.getsampwidth() != 2:
                raise ValueError("Synthetic fixture must be mono PCM16")
            pcm = np.frombuffer(reader.readframes(reader.getnframes()), dtype=np.int16)
            audio = agent.resample_to_16k(pcm, reader.getframerate())
        active = np.flatnonzero(np.abs(audio) > 0.02)
        if not len(active):
            raise ValueError("Synthetic fixture has no measurable speech onset")
        # The first retained audible sample is the independent onset oracle.
        cls.speech = audio[active[0]:active[0] + 2 * RATE].copy()
        if len(cls.speech) != 2 * RATE:
            raise ValueError("Synthetic fixture must provide at least two seconds of speech")
        with patch.object(agent, "SHERPA_MODEL_DIR", MODELS):
            cls.recognizer = agent.build_offline_recognizer()
        cls.onset_errors = []

    @classmethod
    def tearDownClass(cls):
        if cls.onset_errors:
            print(f"Real-model onsets={len(cls.onset_errors)} max_error_seconds={max(cls.onset_errors):.6f}")

    def setUp(self):
        self.now = EPOCH
        self.enterContext(patch.object(agent, "SILERO_VAD_PATH", VAD_MODEL))
        self.enterContext(patch.object(agent, "build_offline_recognizer", return_value=self.recognizer))
        self.enterContext(patch.object(agent, "time", SimpleNamespace(time=lambda: self.now)))
        self.pipeline = agent.SpeakerPipeline("patient", "synthetic-model-room")

    def feed(self, audio, start=EPOCH, pipeline=None):
        pipeline = self.pipeline if pipeline is None else pipeline
        results = []
        for offset in range(0, len(audio), 320):
            self.now = start + offset / RATE
            pipeline.feed(audio[offset:offset + 320], frame_start_ts=self.now)
            results.extend(pipeline.pop_finished_segments())
        return results

    def assert_onsets(self, results, expected):
        self.assertEqual(len(results), len(expected), "real STT must retain every valid fixture segment")
        for result, onset in zip(results, expected):
            error = abs(result["start_ts"] - onset)
            self.onset_errors.append(error)
            self.assertLessEqual(error, 0.250, f"speech onset error {error:.6f}s")
            self.assertGreaterEqual(len(result["text"]), agent.MIN_TEXT_CHARS)

    def test_real_models_initial_silence(self):
        results = self.feed(np.concatenate([silence(3), self.speech, silence(1)]))
        self.assert_onsets(results, [EPOCH + 3])

    def test_real_models_180_seconds_of_silence(self):
        results = self.feed(np.concatenate([silence(180), self.speech, silence(1)]))
        self.assert_onsets(results, [EPOCH + 180])

    def test_real_models_gap_preserves_both_pending_utterances(self):
        # Keep speech active at the cut, rather than cutting after the fixture's
        # internal pause. A 100ms PCM lead-in gives Silero its normal cold start.
        pending = np.concatenate([silence(0.1), self.speech[:RATE]])
        results = self.feed(pending)
        self.assertTrue(self.pipeline.vad.is_speech_detected())
        self.assertEqual(results, [])
        results += self.feed(np.concatenate([pending, silence(1)]), start=EPOCH + 182)
        results += self.pipeline.finish()
        self.assert_onsets(results, [EPOCH + 0.1, EPOCH + 182.1])
        self.assertEqual(self.pipeline.finish(), [])

    def test_real_models_multiple_segments_and_silent_mute(self):
        results = self.feed(np.concatenate([
            silence(3), self.speech, silence(2), self.speech, silence(1)
        ]))
        self.assert_onsets(results, [EPOCH + 3, EPOCH + 7])

    def test_real_models_180_second_pause_after_speech_with_incoming_frames(self):
        results = self.feed(np.concatenate([
            silence(0.1), self.speech, silence(180), self.speech, silence(1)
        ]))
        self.assert_onsets(results, [EPOCH + 0.1, EPOCH + 182.1])

    def test_real_models_two_speakers_and_rejoin(self):
        doctor = agent.SpeakerPipeline("doctor", "synthetic-model-room")
        rejoined = agent.SpeakerPipeline("patient", "synthetic-model-room")
        # Decode in a different order from speech; timestamp order must survive.
        utterance = np.concatenate([silence(0.1), self.speech, silence(1)])
        later = self.feed(utterance, start=EPOCH + 8)
        earlier = self.feed(utterance, start=EPOCH + 3, pipeline=doctor)
        last = self.feed(np.concatenate([silence(1), self.speech, silence(1)]), start=EPOCH + 190, pipeline=rejoined)
        self.assert_onsets(sorted(later + earlier + last, key=lambda s: s["start_ts"]),
                           [EPOCH + 3.1, EPOCH + 8.1, EPOCH + 191])


if __name__ == "__main__":
    unittest.main()
