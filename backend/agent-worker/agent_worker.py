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
    cfg.silero_vad.min_silence_duration = 0.8

    # Tối thiểu 0.5 giây có tiếng mới xử lý → lọc fragment ngắn (ho, tiếng click, ...)
    cfg.silero_vad.min_speech_duration = 0.5

    cfg.sample_rate = TARGET_SAMPLE_RATE
    return sherpa_onnx.VoiceActivityDetector(cfg, buffer_size_in_seconds=30)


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

class SpeakerPipeline:
    """VAD + offline STT riêng cho mỗi participant."""

    def __init__(self, speaker_role: str, room_name: str):
        self.speaker_role = speaker_role
        self.room_name    = room_name
        self.vad          = build_vad()
        self.recognizer   = build_offline_recognizer()
        self._pending     = np.empty(0, dtype=np.float32)
        self.utterance_start_ts: float | None = None

    def feed(self, samples_f32: np.ndarray) -> None:
        if self.utterance_start_ts is None:
            self.utterance_start_ts = time.time()
        self._pending = np.concatenate([self._pending, samples_f32])
        # Đưa từng window 512-sample vào VAD
        while len(self._pending) >= VAD_WINDOW_SAMPLES:
            window        = self._pending[:VAD_WINDOW_SAMPLES]
            self._pending = self._pending[VAD_WINDOW_SAMPLES:]
            self.vad.accept_waveform(window)

    def pop_finished_segments(self) -> list[dict]:
        """Lấy các segment VAD đã xác định hoàn chỉnh, decode bằng OfflineRecognizer."""
        results = []
        while not self.vad.empty():
            segment = self.vad.front
            self.vad.pop()

            stream = self.recognizer.create_stream()
            stream.accept_waveform(TARGET_SAMPLE_RATE, segment.samples)
            self.recognizer.decode_stream(stream)

            text = stream.result.text.strip()

            # Lọc kết quả rỗng hoặc quá ngắn (fragment nhiễu)
            if len(text) < MIN_TEXT_CHARS:
                self.utterance_start_ts = None
                continue

            results.append({
                "room_name" : self.room_name,
                "speaker"   : self.speaker_role,
                "text"      : text,
                "start_ts"  : self.utterance_start_ts or time.time(),
                "end_ts"    : time.time(),
            })
            self.utterance_start_ts = None
        return results


# ─── Backend push ─────────────────────────────────────────────────────────────

async def push_transcript_segment(client: httpx.AsyncClient, segment: dict) -> None:
    try:
        resp = await client.post(
            f"{BACKEND_API_URL}/api/v1/calls/transcript-segments",
            json    = segment,
            headers = {"X-Internal-Secret": INTERNAL_API_SECRET},
            timeout = 5.0,
        )
        resp.raise_for_status()
    except Exception:
        logger.exception("Không gửi được transcript segment: %s", segment)


# ─── Per-participant audio handler ────────────────────────────────────────────

def parse_speaker_role(identity: str) -> str:
    """'doctor:<uuid>' → 'doctor', 'patient:<uuid>' → 'patient'."""
    return identity.split(":")[0] if ":" in identity else identity


async def handle_participant_audio(
    track       : rtc.Track,
    participant : rtc.RemoteParticipant,
    room_name   : str,
    http_client : httpx.AsyncClient,
) -> None:
    speaker_role = parse_speaker_role(participant.identity)
    pipeline     = SpeakerPipeline(speaker_role, room_name)

    # Yêu cầu LiveKit gửi audio ở 16 kHz mono để khớp trực tiếp với model
    audio_stream = rtc.AudioStream(track, sample_rate=TARGET_SAMPLE_RATE, num_channels=1)
    logger.info("Bắt đầu STT cho participant=%s role=%s", participant.identity, speaker_role)

    async for event in audio_stream:
        frame = event.frame
        pcm   = np.frombuffer(frame.data, dtype=np.int16)

        # Nếu LiveKit vẫn gửi multi-channel thì down-mix thủ công
        if frame.num_channels > 1:
            pcm = pcm.reshape(-1, frame.num_channels).mean(axis=1).astype(np.int16)

        # resample chỉ thực sự chạy khi src_rate != 16000
        samples_16k = resample_to_16k(pcm, frame.sample_rate)
        pipeline.feed(samples_16k)

        for seg in pipeline.pop_finished_segments():
            logger.info("[%s] %s", seg["speaker"], seg["text"])
            asyncio.create_task(push_transcript_segment(http_client, seg))


# ─── Entrypoint ───────────────────────────────────────────────────────────────

async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)
    room_name   = ctx.room.name          # dạng "appointment-<uuid>"
    http_client = httpx.AsyncClient()

    @ctx.room.on("track_subscribed")
    def on_track_subscribed(
        track       : rtc.Track,
        publication : rtc.RemoteTrackPublication,
        participant : rtc.RemoteParticipant,
    ) -> None:
        if track.kind == rtc.TrackKind.KIND_AUDIO:
            asyncio.create_task(
                handle_participant_audio(track, participant, room_name, http_client)
            )


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc = entrypoint,
            ws_url         = LIVEKIT_URL,
            api_key        = LIVEKIT_API_KEY,
            api_secret     = LIVEKIT_API_SECRET,
        )
    )
