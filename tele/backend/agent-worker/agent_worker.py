"""
LiveKit Agent worker — self-hosted.

Pipeline: VAD (silero) tách ranh giới câu → OfflineRecognizer (Zipformer-vi) giải mã.

Các cải thiện độ chính xác so với bản đầu:
  1. VAD threshold cao hơn (0.6) → ít kích hoạt nhầm trên tiếng ồn nền / audio leak.
  2. min_silence_duration dài hơn (0.8s) → VAD chờ đủ khoảng lặng, không cắt giữa câu.
  3. min_speech_duration dài hơn (0.5s) → lọc fragment ngắn (< 0.5s) không phải lời nói.
  4. MIN_TEXT_CHARS filter → không lưu kết quả STT dưới 3 ký tự (nhiễu model).
  5. Lowercase + strip trước khi filter để tránh bỏ sót do chữ hoa.
  6. AudioStream yêu cầu sample_rate=16000 trực tiếp → bỏ bước resample thủ công khi
     LiveKit server đã gửi đúng rate.
"""

import asyncio
import logging
import os
import time
import uuid
from collections import deque
from dataclasses import dataclass
from math import gcd

import numpy as np
from scipy.signal import resample_poly
import httpx
import sherpa_onnx

from livekit import rtc
from livekit.agents import JobContext, WorkerOptions, cli, AutoSubscribe

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("stt-agent")

LIVEKIT_URL       = os.environ["LIVEKIT_URL"]
LIVEKIT_API_KEY   = os.environ["LIVEKIT_API_KEY"]
LIVEKIT_API_SECRET = os.environ["LIVEKIT_API_SECRET"]
BACKEND_API_URL   = os.environ["BACKEND_API_URL"]
INTERNAL_API_SECRET = os.environ["INTERNAL_API_SECRET"]
SHERPA_MODEL_DIR  = os.environ["SHERPA_MODEL_DIR"]
SILERO_VAD_PATH   = os.environ.get("SILERO_VAD_PATH", "/models/silero_vad.onnx")

TARGET_SAMPLE_RATE = 16000
VAD_WINDOW_SAMPLES = 512   # silero-vad yêu cầu window 512 samples ở 16kHz (~32ms)
MIN_TEXT_CHARS     = 3     # lọc kết quả STT quá ngắn (nhiễu / fragment)
MIN_SILENCE_SECONDS = 0.8
VAD_BUFFER_SECONDS = 30
MAX_AUDIO_BACKLOG_SECONDS = 30
RESUME_AUDIO_BACKLOG_SECONDS = 15
# Chỉ hiệu chỉnh metadata onset sau khi VAD xác nhận speech; không đổi audio STT.
ONSET_LOOKBACK_SAMPLES = TARGET_SAMPLE_RATE // 4
ONSET_HISTORY_SAMPLES = TARGET_SAMPLE_RATE
ONSET_WINDOW_SAMPLES = TARGET_SAMPLE_RATE // 100
ONSET_MIN_RMS = 0.01


# ─── Build model objects (gọi 1 lần per process) ────────────────────────────

def build_offline_recognizer() -> sherpa_onnx.OfflineRecognizer:
    return sherpa_onnx.OfflineRecognizer.from_transducer(
        tokens  = f"{SHERPA_MODEL_DIR}/tokens.txt",
        encoder = f"{SHERPA_MODEL_DIR}/encoder-epoch-12-avg-8.int8.onnx",
        decoder = f"{SHERPA_MODEL_DIR}/decoder-epoch-12-avg-8.onnx",
        joiner  = f"{SHERPA_MODEL_DIR}/joiner-epoch-12-avg-8.int8.onnx",
        num_threads    = 2,
        sample_rate    = TARGET_SAMPLE_RATE,
        feature_dim    = 80,
        decoding_method = "greedy_search",
    )


def build_vad() -> sherpa_onnx.VoiceActivityDetector:
    cfg = sherpa_onnx.VadModelConfig()
    cfg.silero_vad.model = SILERO_VAD_PATH

    # ── Các tham số ảnh hưởng trực tiếp đến chất lượng ──
    # threshold cao hơn → ít false-positive trên tiếng ồn nền / audio leak từ loa
    cfg.silero_vad.threshold = 0.60

    # Chờ ít nhất 0.8 giây im lặng mới coi là hết câu → tránh cắt giữa câu khi nói chậm
    cfg.silero_vad.min_silence_duration = MIN_SILENCE_SECONDS

    # Tối thiểu 0.5 giây có tiếng mới xử lý → lọc fragment ngắn (ho, tiếng click, ...)
    cfg.silero_vad.min_speech_duration = 0.5

    cfg.sample_rate = TARGET_SAMPLE_RATE
    return sherpa_onnx.VoiceActivityDetector(cfg, buffer_size_in_seconds=VAD_BUFFER_SECONDS)


# ─── Audio helpers ────────────────────────────────────────────────────────────

def resample_to_16k(pcm_i16: np.ndarray, src_rate: int) -> np.ndarray:
    """int16 PCM → float32 [-1,1], resample về 16 kHz nếu cần."""
    f32 = pcm_i16.astype(np.float32) / 32768.0
    if src_rate == TARGET_SAMPLE_RATE:
        return f32
    g    = gcd(src_rate, TARGET_SAMPLE_RATE)
    up   = TARGET_SAMPLE_RATE // g
    down = src_rate // g
    return resample_poly(f32, up, down).astype(np.float32)


# ─── Per-speaker pipeline ─────────────────────────────────────────────────────

@dataclass(frozen=True)
class _SampleSpan:
    first: int
    end: int
    start_ts: float


class SpeakerPipeline:
    """VAD + offline STT riêng cho mỗi participant."""

    def __init__(self, speaker_role: str, room_name: str):
        self.speaker_role = speaker_role
        self.room_name    = room_name
        self.vad          = build_vad()
        self.recognizer   = build_offline_recognizer()
        self._pending: np.ndarray = np.empty(0, dtype=np.float32)
        self._spans: deque[_SampleSpan] = deque()
        self._sample_count = 0
        self._last_frame_end_ts: float | None = None
        self._speech_anchor: tuple[int, float] | None = None
        self._ready: deque[tuple[np.ndarray, float]] = deque()
        self._onset_audio: np.ndarray = np.empty(0, dtype=np.float32)
        self._onset_first = 0

    def _speech_start_time(self, start: int) -> float:
        if self._speech_anchor is not None and self._speech_anchor[0] == start:
            return self._speech_anchor[1]
        if start < self._onset_first:
            return self._sample_time(start)
        first = max(self._onset_first, start - ONSET_LOOKBACK_SAMPLES)
        end = min(self._sample_count, start + ONSET_WINDOW_SAMPLES)
        audio = self._onset_audio[first - self._onset_first:end - self._onset_first]
        background_end = max(0, first - self._onset_first)
        background = self._onset_audio[:background_end]
        floor = float(np.sqrt(np.median(background * background))) if len(background) else 0.0
        threshold = max(ONSET_MIN_RMS, 3 * floor) ** 2
        # Ba cửa sổ liên tiếp (30ms) loại tiếng bật đơn lẻ. VAD vẫn là điều kiện
        # tạo segment; energy không tạo speech hoặc đưa mẫu khác vào recognizer.
        for offset in range(0, max(0, len(audio) - 3 * ONSET_WINDOW_SAMPLES + 1), ONSET_WINDOW_SAMPLES):
            windows = audio[offset:offset + 3 * ONSET_WINDOW_SAMPLES].reshape(3, ONSET_WINDOW_SAMPLES)
            if np.all(np.mean(windows * windows, axis=1) >= threshold):
                # Tiền tố phải nối tới speech đã xác nhận; không lấy một tiếng
                # động riêng trước đó rồi băng qua một khoảng lặng dài.
                rest = audio[offset:len(audio) // ONSET_WINDOW_SAMPLES * ONSET_WINDOW_SAMPLES]
                voiced = np.mean(rest.reshape(-1, ONSET_WINDOW_SAMPLES) ** 2, axis=1) >= threshold
                if any(not voiced[i:i + 4].any() for i in range(max(0, len(voiced) - 3))):
                    continue
                return self._sample_time(min(start, first + offset))
        return self._sample_time(start)

    def _sample_time(self, position: int) -> float:
        if self._speech_anchor is not None and self._speech_anchor[0] == position:
            return self._speech_anchor[1]
        for span in reversed(self._spans):
            if span.first <= position < span.end:
                return span.start_ts + (position - span.first) / TARGET_SAMPLE_RATE
        raise ValueError("VAD boundary is outside captured audio")

    def _capture_segments(self) -> None:
        while not self.vad.empty():
            segment = self.vad.front
            start_ts = self._speech_start_time(int(segment.start))
            # front is invalidated by pop(): snapshot both metadata and samples first.
            samples = np.array(segment.samples, dtype=np.float32, copy=True)
            self.vad.pop()
            self._ready.append((samples, start_ts))

    def _close_span(self) -> None:
        if len(self._pending):
            # Preserve the real tail; only pad the incomplete model window.
            self.vad.accept_waveform(np.pad(
                self._pending, (0, VAD_WINDOW_SAMPLES - len(self._pending))
            ))
        self.vad.flush()
        self._capture_segments()
        self.vad.reset()
        self._pending = np.empty(0, dtype=np.float32)
        self._spans.clear()
        self._sample_count = 0
        self._last_frame_end_ts = None
        self._speech_anchor = None
        self._onset_audio = np.empty(0, dtype=np.float32)
        self._onset_first = 0

    def feed(self, samples_f32: np.ndarray, *, frame_start_ts: float | None = None) -> None:
        if not len(samples_f32):
            return
        if frame_start_ts is None:
            frame_start_ts = time.time()
        if (self._last_frame_end_ts is not None
                and abs(frame_start_ts - self._last_frame_end_ts) > MIN_SILENCE_SECONDS):
            # Do not concatenate across delivery gaps or UTC clock steps.
            self._close_span()
        end = self._sample_count + len(samples_f32)
        self._spans.append(_SampleSpan(self._sample_count, end, frame_start_ts))
        self._sample_count = end
        self._onset_audio = np.concatenate([self._onset_audio, samples_f32])
        self._last_frame_end_ts = frame_start_ts + len(samples_f32) / TARGET_SAMPLE_RATE
        self._pending = np.concatenate([self._pending, samples_f32])
        # Đưa từng window 512-sample vào VAD
        while len(self._pending) >= VAD_WINDOW_SAMPLES:
            window        = self._pending[:VAD_WINDOW_SAMPLES]
            self._pending = self._pending[VAD_WINDOW_SAMPLES:]
            self.vad.accept_waveform(window)
        self._capture_segments()
        if self.vad.is_speech_detected():
            start = int(self.vad.current_segment.start)
            if self._speech_anchor is None or self._speech_anchor[0] != start:
                self._speech_anchor = (start, self._speech_start_time(start))
        else:
            self._speech_anchor = None
        # Finished starts are already snapshotted, and an active start has an
        # anchor. Silence must not accumulate per-frame metadata for the call.
        cutoff = self._sample_count - VAD_BUFFER_SECONDS * TARGET_SAMPLE_RATE
        while self._spans and self._spans[0].end <= cutoff:
            self._spans.popleft()
        if len(self._onset_audio) > ONSET_HISTORY_SAMPLES:
            self._onset_audio = self._onset_audio[-ONSET_HISTORY_SAMPLES:]
            self._onset_first = self._sample_count - len(self._onset_audio)

    def finish(self) -> list[dict]:
        """Finalize valid pending audio before a stream boundary or normal EOF."""
        self._close_span()
        return self.pop_finished_segments()

    def pop_finished_segments(self) -> list[dict]:
        """Lấy các segment VAD đã xác định hoàn chỉnh, decode bằng OfflineRecognizer."""
        results = []
        self._capture_segments()
        while self._ready:
            samples, start_ts = self._ready.popleft()

            stream = self.recognizer.create_stream()
            stream.accept_waveform(TARGET_SAMPLE_RATE, samples)
            self.recognizer.decode_stream(stream)

            text = stream.result.text.strip()

            # Lọc kết quả rỗng hoặc quá ngắn (fragment nhiễu)
            if len(text) < MIN_TEXT_CHARS:
                continue

            results.append({
                "room_name" : self.room_name,
                "speaker"   : self.speaker_role,
                "text"      : text,
                "start_ts"  : start_ts,
                "end_ts"    : time.time(),
            })
        return results


# ─── Backend push ─────────────────────────────────────────────────────────────


async def push_transcript_segment(client: httpx.AsyncClient, segment: dict) -> None:
    try:
        resp = await client.post(
            f"{BACKEND_API_URL}/api/v1/calls/transcript-segments",
            json=segment,
            headers={"X-Internal-Secret": INTERNAL_API_SECRET},
            timeout=5.0,
        )
        resp.raise_for_status()
    except Exception as exc:
        # Không ghi nội dung tư vấn, HTTP body hoặc thông tin xác thực vào log.
        logger.warning(
            "transcript category=ingest_failed error_type=%s", type(exc).__name__
        )


# ─── Per-participant audio handler ────────────────────────────────────────────


def parse_speaker_role(identity: str) -> str:
    """'doctor:<uuid>' → 'doctor', 'patient:<uuid>' → 'patient'."""
    return identity.split(":")[0] if ":" in identity else identity


_STREAM_BOUNDARY = object()
_AUDIO_END = object()


class _AudioInbox:
    """FIFO hữu hạn; quá tải bỏ phần chưa nhận và giữ receiver để phục hồi."""

    def __init__(self):
        self.queue: asyncio.Queue = asyncio.Queue()
        self.buffered_ns = 0
        self.closed = False
        self._last_was_boundary = False
        self.overloaded = False
        self.changed = asyncio.Event()
        self.gap: dict | None = None
        self.worker_id = str(uuid.uuid4())
        self.publication_id = "unknown"
        self.peak_buffered_ns = 0
        self._dropped_ns = 0

    @property
    def buffered_seconds(self):
        return self.buffered_ns / 1_000_000_000

    def _drop(self, start_ts, duration_ns):
        if self.gap is None:
            self.gap = {"event_id": str(uuid.uuid4()), "worker_id": self.worker_id,
                        "version": 0, "start_ts": start_ts, "end_ts": start_ts,
                        "dropped_duration_ms": 0, "dropped_frames": 0, "gap_count": 0,
                        "recovered": False}
        if not self.overloaded:
            self.overloaded = True
            self.gap["gap_count"] += 1
            # Marker nằm sau phần đã nhận và trước mọi frame sẽ nhận lại.
            self.boundary()
            logger.warning("transcript category=audio_backlog_started event_id=%s", self.gap["event_id"])
        self.gap["version"] += 1
        self.gap["end_ts"] = max(self.gap["end_ts"], start_ts + duration_ns / 1_000_000_000)
        self.gap["dropped_frames"] += 1
        self._dropped_ns += duration_ns
        self.gap["dropped_duration_ms"] = (self._dropped_ns + 999_999) // 1_000_000
        self.gap["recovered"] = False
        self.changed.set()

    def put_frame(self, frame, start_ts: float) -> bool:
        if self.closed:
            return False
        duration = (frame.samples_per_channel * 1_000_000_000 + frame.sample_rate - 1) // frame.sample_rate
        if (self.buffered_ns + duration > MAX_AUDIO_BACKLOG_SECONDS * 1_000_000_000
                or self.overloaded and self.buffered_ns > RESUME_AUDIO_BACKLOG_SECONDS * 1_000_000_000):
            self._drop(start_ts, duration)
            return False
        if self.overloaded:
            assert self.gap is not None
            self.overloaded = False
            self.gap["recovered"] = True
            self.gap["version"] += 1
            self.changed.set()
            logger.info("transcript category=audio_backlog_recovered event_id=%s", self.gap["event_id"])
        self.buffered_ns += duration
        self.peak_buffered_ns = max(self.peak_buffered_ns, self.buffered_ns)
        self.queue.put_nowait((frame, start_ts, duration))
        self._last_was_boundary = False
        return True

    def boundary(self) -> None:
        if not self.closed and not self._last_was_boundary:
            self.queue.put_nowait(_STREAM_BOUNDARY)
            self._last_was_boundary = True

    def close(self) -> None:
        if not self.closed:
            self.closed = True
            self.queue.put_nowait(_AUDIO_END)


class _GapReporter:
    """Một snapshot tổng hợp/publication; retry metadata không phát lại transcript."""

    def __init__(self, client, inbox, room_name, speaker):
        self.client, self.inbox = client, inbox
        self.room_name, self.speaker = room_name, speaker
        self.stopped = asyncio.Event()
        self.task = asyncio.create_task(self.run())

    async def run(self):
        sent_version = 0
        final_attempts = 0
        failures = 0
        while True:
            await self.inbox.changed.wait()
            self.inbox.changed.clear()
            gap = self.inbox.gap
            if gap is None or gap["version"] <= sent_version:
                if self.stopped.is_set():
                    return
                continue
            payload = {**gap, "room_name": self.room_name, "speaker": self.speaker,
                       "publication_id": self.inbox.publication_id}
            try:
                response = await self.client.post(
                    f"{BACKEND_API_URL}/api/v1/calls/transcript-gaps", json=payload,
                    headers={"X-Internal-Secret": INTERNAL_API_SECRET}, timeout=5.0,
                )
                response.raise_for_status()
                sent_version = payload["version"]
                if failures:
                    logger.info("transcript category=gap_report_recovered")
                failures = 0
            except Exception as exc:
                failures += 1
                if failures == 1:
                    logger.warning("transcript category=gap_report_failed error_type=%s", type(exc).__name__)
                if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in (400, 401, 403, 404, 409, 422):
                    return
            if self.stopped.is_set():
                assert self.inbox.gap is not None
                if sent_version >= self.inbox.gap["version"]:
                    return
                final_attempts += 1
                if final_attempts >= 2:
                    return
            else:
                try:
                    await asyncio.wait_for(self.stopped.wait(), timeout=min(2 ** min(failures, 4), 10))
                except asyncio.TimeoutError:
                    pass
            assert self.inbox.gap is not None
            if self.inbox.gap["version"] > sent_version:
                self.inbox.changed.set()

    async def close(self):
        self.stopped.set()
        self.inbox.changed.set()
        await self.task


def _process_audio_frame(pipeline, frame, start_ts):
    pcm = np.frombuffer(frame.data, dtype=np.int16)
    if frame.num_channels > 1:
        pcm = pcm.reshape(-1, frame.num_channels).mean(axis=1).astype(np.int16)
    samples_16k = resample_to_16k(pcm, frame.sample_rate)
    pipeline.feed(samples_16k, frame_start_ts=start_ts)
    return pipeline.pop_finished_segments()


def _process_audio_batch(pipeline, batch):
    # Chỉ gom việc offload, giữ timestamp/range riêng của từng frame.
    results = []
    for frame, start_ts, _ in batch:
        results.extend(_process_audio_frame(pipeline, frame, start_ts))
    return results


async def handle_participant_audio(
    track: rtc.Track,
    participant: rtc.RemoteParticipant,
    room_name: str,
    http_client: httpx.AsyncClient,
    inbox: _AudioInbox | None = None,
) -> None:
    speaker_role = parse_speaker_role(participant.identity)
    if speaker_role not in {"doctor", "patient"}:
        return
    # Yêu cầu LiveKit gửi audio ở 16 kHz mono để khớp trực tiếp với model
    audio_stream = rtc.AudioStream(
        track, sample_rate=TARGET_SAMPLE_RATE, num_channels=1
    )
    logger.info("transcript category=audio_started role=%s", speaker_role)
    if inbox is None:
        inbox = _AudioInbox()
    reporter = _GapReporter(http_client, inbox, room_name, speaker_role)

    async def receive_audio():
        try:
            async for event in audio_stream:
                frame = event.frame
                # AudioFrame has no sender capture timestamp. Record receipt
                # before STT/HTTP waits. Read current UTC for each frame: an
                # epoch/monotonic offset can change across host suspension.
                end_ts = time.time()
                duration = frame.samples_per_channel / frame.sample_rate
                inbox.put_frame(frame, end_ts - duration)
        finally:
            inbox.close()

    async def consume_audio():
        pipeline = await asyncio.to_thread(SpeakerPipeline, speaker_role, room_name)
        pending_item = None
        while True:
            item = pending_item if pending_item is not None else await inbox.queue.get()
            pending_item = None
            if item is _AUDIO_END:
                break
            if item is _STREAM_BOUNDARY:
                segments = await asyncio.to_thread(pipeline.finish)
            else:
                batch = [item]
                duration = item[2]
                # Không chờ gom batch, không đi qua marker, tối đa 100ms/10 frame.
                while len(batch) < 10 and not inbox.queue.empty():
                    following = inbox.queue.get_nowait()
                    if following is _AUDIO_END or following is _STREAM_BOUNDARY or duration + following[2] > 100_000_000:
                        pending_item = following
                        break
                    batch.append(following)
                    duration += following[2]
                inbox.buffered_ns = max(0, inbox.buffered_ns - duration)
                segments = await asyncio.to_thread(_process_audio_batch, pipeline, batch)
            for segment in segments:
                await push_transcript_segment(http_client, segment)
        for segment in await asyncio.to_thread(pipeline.finish):
            await push_transcript_segment(http_client, segment)

    receiver = asyncio.create_task(receive_audio())
    consumer = asyncio.create_task(consume_audio())

    async def stop_and_drain():
        receiver.cancel()
        await asyncio.gather(receiver, return_exceptions=True)
        try:
            # This task remains the owner of any decode or HTTP operation.
            await consumer
        finally:
            try:
                await reporter.close()
            finally:
                await audio_stream.aclose()

    try:
        await asyncio.shield(consumer)
        await receiver
    finally:
        # Repeated cancellation must not let the outer owner finish while its
        # consumer still uses the shared client. Shield the entire cleanup,
        # including receiver shutdown, then propagate cancellation afterwards.
        cleanup = asyncio.create_task(stop_and_drain())
        interrupted = False
        while not cleanup.done():
            try:
                await asyncio.shield(cleanup)
            except asyncio.CancelledError:
                interrupted = True
        cleanup.result()
        if interrupted:
            raise asyncio.CancelledError


# ─── Entrypoint ───────────────────────────────────────────────────────────────


async def entrypoint(ctx: JobContext) -> None:
    http_client = httpx.AsyncClient()
    audio_tasks: dict[tuple[str, str], asyncio.Task] = {}
    audio_inputs: dict[tuple[str, str], _AudioInbox] = {}
    pending_tasks: set[asyncio.Task] = set()
    closed = False

    async def shutdown() -> None:
        nonlocal closed
        if closed:
            return
        closed = True
        tasks = list(pending_tasks)
        for task in tasks:
            if not task.cancelling():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        audio_tasks.clear()
        audio_inputs.clear()
        pending_tasks.clear()
        await http_client.aclose()

    ctx.add_shutdown_callback(shutdown)

    # Đăng ký trước connect: audio có thể được subscribe ngay trong room.connect.
    @ctx.room.on("track_subscribed")
    def on_track_subscribed(
        track: rtc.Track,
        publication: rtc.RemoteTrackPublication,
        participant: rtc.RemoteParticipant,
    ) -> None:
        if closed or track.kind != rtc.TrackKind.KIND_AUDIO:
            return
        if parse_speaker_role(participant.identity) not in {"doctor", "patient"}:
            return
        key = (participant.identity, publication.sid)
        previous = audio_tasks.get(key)
        if previous is not None and not previous.done() and not previous.cancelling():
            return
        inbox = _AudioInbox()
        inbox.publication_id = publication.sid
        audio_inputs[key] = inbox
        task = asyncio.create_task(
            handle_participant_audio(track, participant, ctx.room.name, http_client, inbox)
        )
        audio_tasks[key] = task
        pending_tasks.add(task)

        def finished(done: asyncio.Task) -> None:
            pending_tasks.discard(done)
            if audio_tasks.get(key) is done:
                audio_tasks.pop(key, None)
                audio_inputs.pop(key, None)
            if not done.cancelled() and (error := done.exception()) is not None:
                logger.warning(
                    "transcript category=audio_failed error_type=%s",
                    type(error).__name__,
                )

        task.add_done_callback(finished)

    @ctx.room.on("track_unsubscribed")
    def on_track_unsubscribed(track, publication, participant) -> None:
        task = audio_tasks.get((participant.identity, publication.sid))
        if task is not None and not task.cancelling():
            task.cancel()

    @ctx.room.on("participant_disconnected")
    def on_participant_disconnected(participant) -> None:
        for (identity, _), task in list(audio_tasks.items()):
            if identity == participant.identity and not task.cancelling():
                task.cancel()

    @ctx.room.on("track_muted")
    def on_track_boundary(participant, publication) -> None:
        inbox = audio_inputs.get((participant.identity, publication.sid))
        if inbox is not None:
            inbox.boundary()

    @ctx.room.on("reconnecting")
    def on_connection_boundary() -> None:
        for inbox in audio_inputs.values():
            inbox.boundary()

    # The stop event already closed the old span. A resume notification may
    # arrive after new PCM; closing again would cut or discard its speech prefix.

    try:
        await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)
        # Bao phủ audio đã có trước khi agent tham gia; cùng khóa với event để
        # không chạy hai recognizer/gửi transcript trùng cho một publication.
        for participant in ctx.room.remote_participants.values():
            for publication in participant.track_publications.values():
                if publication.track is not None:
                    on_track_subscribed(publication.track, publication, participant)
    except BaseException:
        await shutdown()
        raise


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc = entrypoint,
            ws_url         = LIVEKIT_URL,
            api_key        = LIVEKIT_API_KEY,
            api_secret     = LIVEKIT_API_SECRET,
        )
    )
