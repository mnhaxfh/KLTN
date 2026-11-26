"""Sample-boundary regressions; the boundary VAD below is a unit-test double.

No recordings or patient data: positive samples mark exact speech intervals.
Real Silero/Zipformer verification is a separate integration suite.
"""

from collections import deque
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

from test_agent_worker import agent


RATE = agent.TARGET_SAMPLE_RATE
EPOCH = 1_790_000_000.0
SAMPLE_TOLERANCE = 1 / RATE


class BoundaryVAD:
    def __init__(self):
        self.config = SimpleNamespace(
            silero_vad=SimpleNamespace(min_speech_duration=0.5)
        )
        self.queue = deque()
        self.position = 0
        self.start = None
        self.parts = []

    def accept_waveform(self, samples):
        mask = np.asarray(samples) > 0.5
        cuts = [0, *list(np.flatnonzero(np.diff(mask.astype(int))) + 1), len(mask)]
        for left, right in zip(cuts, cuts[1:]):
            if mask[left]:
                if self.start is None:
                    self.start = self.position + left
                self.parts.append(np.asarray(samples[left:right]).copy())
            elif self.start is not None:
                self.flush()
        self.position += len(samples)

    def empty(self):
        return not self.queue

    @property
    def front(self):
        return self.queue[0]

    @property
    def current_segment(self):
        return SimpleNamespace(start=-1 if self.start is None else self.start)

    def is_speech_detected(self):
        return self.start is not None

    def pop(self):
        self.queue.popleft()

    def flush(self):
        if self.start is not None:
            self.queue.append(SimpleNamespace(
                start=self.start, samples=np.concatenate(self.parts)
            ))
            self.start = None
            self.parts = []

    def reset(self):
        self.queue.clear()
        self.position = 0
        self.start = None
        self.parts = []


class Recognizer:
    def __init__(self):
        self.audio = []

    def create_stream(self):
        return SimpleNamespace(
            accept_waveform=lambda rate, samples: self.audio.append(
                np.asarray(samples).copy()
            ),
            result=SimpleNamespace(text="synthetic utterance"),
        )

    def decode_stream(self, stream):
        pass


def silence(seconds):
    return np.zeros(round(seconds * RATE), dtype=np.float32)


def speech(seconds):
    return np.ones(round(seconds * RATE), dtype=np.float32)


class TimestampRegressions(unittest.TestCase):
    def setUp(self):
        self.now = EPOCH
        self.vad = BoundaryVAD()
        self.recognizer = Recognizer()
        self.enterContext(patch.object(agent, "build_vad", return_value=self.vad))
        self.enterContext(patch.object(
            agent, "build_offline_recognizer", return_value=self.recognizer
        ))
        self.enterContext(patch.object(agent.time, "time", side_effect=lambda: self.now))
        self.pipeline = agent.SpeakerPipeline("patient", "synthetic-room")

    def feed(self, samples):
        results = []
        first_sample_ts = self.now
        for offset in range(0, len(samples), 320):
            self.now = first_sample_ts + offset / RATE
            frame = samples[offset:offset + 320]
            self.pipeline.feed(frame)
            results.extend(self.pipeline.pop_finished_segments())
        self.now = first_sample_ts + len(samples) / RATE
        return results

    def assert_starts(self, segments, expected):
        self.assertEqual(len(segments), len(expected))
        for segment, start in zip(segments, expected):
            self.assertLessEqual(abs(segment["start_ts"] - start), SAMPLE_TOLERANCE)

    def test_initial_silence_is_not_the_first_utterance_start(self):
        segments = self.feed(np.concatenate([silence(3), speech(1), silence(1)]))
        self.assert_starts(segments, [EPOCH + 3])

    def test_180_second_silence_does_not_backdate_speech(self):
        segments = self.feed(np.concatenate([silence(180), speech(1), silence(1)]))
        self.assert_starts(segments, [EPOCH + 180])

    def test_mute_without_frames_preserves_elapsed_wall_time(self):
        self.assertEqual(self.feed(silence(1)), [])
        self.now += 180
        segments = self.feed(np.concatenate([speech(1), silence(1)]))
        self.assert_starts(segments, [EPOCH + 181])

    def test_multiple_pending_segments_keep_their_own_boundaries(self):
        self.pipeline.feed(np.concatenate([
            silence(1), speech(1), silence(1), speech(1), silence(1)
        ]))
        segments = self.pipeline.pop_finished_segments()
        self.assert_starts(segments, [EPOCH + 1, EPOCH + 3])

    def test_180_second_pause_with_incoming_frames_after_an_utterance(self):
        segments = self.feed(np.concatenate([
            speech(1), silence(180), speech(1), silence(1)
        ]))
        self.assert_starts(segments, [EPOCH, EPOCH + 181])


if __name__ == "__main__":
    unittest.main()
