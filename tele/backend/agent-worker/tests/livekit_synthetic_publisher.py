"""Bộ phát PCM giả ở process riêng, tránh tranh event loop với worker/STT."""
import asyncio
import json
import os
import sys
import time
import wave
import numpy as np
from scipy.signal import resample_poly
from math import gcd
from livekit import rtc


async def main():
    room = rtc.Room()
    source = rtc.AudioSource(16000, 1)
    track = rtc.LocalAudioTrack.create_audio_track("synthetic-process", source)
    with wave.open(os.environ["TRANSCRIPT_TEST_SPEECH_WAV"]) as r:
        audio = (
            np.frombuffer(r.readframes(r.getnframes()), np.int16).astype(np.float32)
            / 32768
        )
        rate = r.getframerate()
        if rate != 16000:
            g = gcd(rate, 16000)
            audio = resample_poly(audio, 16000 // g, rate // g).astype(np.float32)
    active = np.flatnonzero(np.abs(audio) > 0.02)
    region = max(
        np.split(active, np.flatnonzero(np.diff(active) > 0.250 * 16000) + 1),
        key=lambda x: x[-1] - x[0],
    )
    first = max(0, int(region[0]) - 1600)
    end = min(len(audio), int(region[-1]) + 1601)
    speech = audio[first:end]
    onset = (int(region[0]) - first) / 16000
    publication = None
    while True:
        line = await asyncio.to_thread(sys.stdin.readline)
        if not line:
            break
        c = json.loads(line)
        op = c["op"]
        result = {}
        if op == "connect":
            await room.connect(c["url"], c["token"])
            publication = await room.local_participant.publish_track(
                track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
            )
            result = {"sid": publication.sid}
        elif op == "play":
            data = np.concatenate(
                [np.zeros(round(c.get("leading", 3) * 16000)), speech, np.zeros(16000)]
            )
            start = time.time()
            point = round((c.get("leading", 3) + onset) * 16000)
            queued = None
            for offset in range(0, len(data), 320):
                pcm = (data[offset : offset + 320] * 32767).astype(np.int16)
                if offset <= point < offset + len(pcm):
                    queued = (
                        time.time() + source.queued_duration + (point - offset) / 16000
                    )
                await source.capture_frame(
                    rtc.AudioFrame(pcm.tobytes(), 16000, 1, len(pcm))
                )
            await source.wait_for_playout()
            result = {"planned": start + c.get("leading", 3) + onset, "queued": queued}
        elif op == "mute":
            track.mute()
        elif op == "unmute":
            track.unmute()
        elif op == "republish":
            await room.local_participant.unpublish_track(publication.sid)
            publication = await room.local_participant.publish_track(
                track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
            )
            result = {"sid": publication.sid}
        elif op == "disconnect":
            await room.disconnect()
        elif op == "close":
            await room.disconnect()
            await source.aclose()
            print(json.dumps(result), flush=True)
            break
        print(json.dumps(result), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
