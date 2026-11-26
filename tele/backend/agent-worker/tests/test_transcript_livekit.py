"""Real SDK -> AudioStream -> Silero/Zipformer -> HTTP -> PostgreSQL test.

Requires the guarded tests.transcript01_local_stack and an isolated LiveKit.
No media, STT, HTTP, repository, or VAD services are mocked. The job-context
adapter only connects the real agent Room without requiring cloud job dispatch.
This does not claim browser or unified-session authentication E2E coverage.
"""

import asyncio
import json
import os
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import wave

import httpx
from livekit import api, rtc
import numpy as np


def complete_synthetic_phrase(audio):
    """Choose a complete acoustic phrase, independently of VAD/STT output.

    The external TTS fixture contains five short phrases with >250ms gaps.
    Its former two-second prefix contains only ~775ms of voiced audio. Use
    the longest complete region, with 100ms of surrounding PCM, so Opus does
    not make a marginal cold-start phrase our segment-delivery oracle.
    """
    active = np.flatnonzero(np.abs(audio) > 0.02)
    if not len(active):
        raise ValueError("Synthetic fixture has no measurable speech")
    regions = np.split(active, np.flatnonzero(np.diff(active) > 0.250 * 16000) + 1)
    region = max(regions, key=lambda value: value[-1] - value[0])
    first = max(0, int(region[0]) - 1600)
    end = min(len(audio), int(region[-1]) + 1601)
    return audio[first:end].copy(), (int(region[0]) - first) / 16000


@unittest.skipUnless(os.getenv("TRANSCRIPT_E2E_ISOLATED") == "1", "Requires isolated LiveKit/STT/HTTP/PostgreSQL stack")
class RealLiveKitPipelineTests(unittest.IsolatedAsyncioTestCase):
    async def test_silence_speakers_mute_pause_and_rejoin_persist_once(self):
        # Import the production worker directly: do not import synthetic unit
        # bootstrap modules, which intentionally replace environment values.
        import agent_worker as agent

        base = os.environ["BACKEND_API_URL"]
        ws = os.environ["LIVEKIT_URL"]
        async with httpx.AsyncClient(base_url=base, timeout=10) as client:
            async with asyncio.timeout(30):
                while True:
                    try:
                        response = await client.get("/test/context")
                        response.raise_for_status()
                        context = response.json()
                        break
                    except httpx.TransportError:
                        await asyncio.sleep(0.2)
            self.assertEqual((await client.get("/test/results")).json(), [],
                             "restart the isolated fixture before repeating this test")
            room_name = context["room_name"]

            def token(identity):
                return api.AccessToken(os.environ["LIVEKIT_API_KEY"], os.environ["LIVEKIT_API_SECRET"]).with_identity(
                    identity
                ).with_grants(api.VideoGrants(room_join=True, room=room_name)).to_jwt()

            agent_room = rtc.Room()
            callbacks = []

            async def connect(**kwargs):
                await agent_room.connect(ws, token("agent:synthetic"))

            ctx = SimpleNamespace(room=agent_room, connect=connect, add_shutdown_callback=callbacks.append)
            # Observe a real received frame, rather than guessing how long model
            # startup/subscription takes. This delegates to the real AudioStream.
            received = {}
            voice_receipts = {}
            last_voice = {}
            real_stream = agent.rtc.AudioStream

            class ObservedAudioStream:
                def __init__(self, track, **kwargs):
                    self.actual = real_stream(track, **kwargs)
                    self.track_sid = track.sid

                def __aiter__(self):
                    return self

                async def __anext__(self):
                    event = await self.actual.__anext__()
                    received.setdefault(self.track_sid, asyncio.Event()).set()
                    # Chẩn đoán một lần/đợt nói, không thay oracle/assertion onset.
                    values = np.frombuffer(event.frame.data, dtype=np.int16)
                    active = np.flatnonzero(np.abs(values.astype(np.float32) / 32768) > 0.02)
                    if len(active):
                        at = agent.time.time() - event.frame.samples_per_channel / event.frame.sample_rate + int(active[0]) / event.frame.sample_rate
                        previous = last_voice.get(self.track_sid)
                        if previous is None or at - previous > 1.5:
                            voice_receipts.setdefault(self.track_sid, []).append(at)
                        last_voice[self.track_sid] = agent.time.time()
                    return event

                async def aclose(self):
                    return await self.actual.aclose()

            observer = patch.object(agent.rtc, "AudioStream", ObservedAudioStream)
            observer.start()
            self.addCleanup(observer.stop)
            await agent.entrypoint(ctx)
            rooms = []
            sources = []
            expected = []
            queue_onsets = []
            with wave.open(os.environ["TRANSCRIPT_TEST_SPEECH_WAV"]) as reader:
                pcm = np.frombuffer(reader.readframes(reader.getnframes()), dtype=np.int16)
                audio = agent.resample_to_16k(pcm, reader.getframerate())
            speech, onset_offset = complete_synthetic_phrase(audio)

            async def receiver_ready(publication):
                async with asyncio.timeout(30):
                    await received.setdefault(publication.sid, asyncio.Event()).wait()

            class Publisher:
                async def command(self, op, **data):
                    async with asyncio.timeout(30):
                        self.proc.stdin.write((json.dumps({'op': op, **data}) + '\n').encode())
                        await self.proc.stdin.drain()
                        line = await self.proc.stdout.readline()
                        if not line:
                            raise RuntimeError('Synthetic publisher stopped before replying')
                        return json.loads(line)

                async def disconnect(self):
                    await self.command('disconnect')

                async def aclose(self):
                    try:
                        if self.proc.returncode is None:
                            await self.command('close')
                    finally:
                        try:
                            await asyncio.wait_for(self.proc.wait(), 5)
                        except asyncio.TimeoutError:
                            self.proc.kill()
                            await self.proc.wait()

            async def publisher(role):
                p = Publisher()
                p.proc = await asyncio.create_subprocess_exec(
                    sys.executable, '-B', str(Path(__file__).with_name('livekit_synthetic_publisher.py')),
                    stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)
                sources.append(p)
                result = await p.command('connect', url=ws, token=token(role + ':' + context[role + '_id']))
                publication = SimpleNamespace(sid=result['sid'])
                rooms.append(p)
                await receiver_ready(publication)
                return p, p, p, publication

            async def play(source, *, leading=3, role):
                result = await source.command('play', leading=leading)
                expected.append((role, result['planned']))
                queue_onsets.append(result['queued'])
            async def wait_rows(count):
                async with asyncio.timeout(30):
                    while True:
                        response = await client.get("/test/results")
                        response.raise_for_status()
                        rows = response.json()
                        if len(rows) >= count:
                            return rows
                        await asyncio.sleep(0.2)

            try:
                doctor, doctor_source, doctor_track, doctor_publication = await publisher("doctor")
                patient, patient_source, patient_track, _ = await publisher("patient")
                await play(doctor_source, leading=3, role="doctor")
                await wait_rows(1)
                await play(patient_source, role="patient")
                await wait_rows(2)
                await doctor_track.command('mute')
                # A real wall-clock gap is mandatory here; no accelerated/fake clock.
                await asyncio.sleep(180)
                unmuted = asyncio.Event()

                def on_unmuted(participant, publication):
                    if publication.sid == doctor_publication.sid:
                        unmuted.set()

                agent_room.on("track_unmuted", on_unmuted)
                await doctor_track.command('unmute')
                await asyncio.wait_for(unmuted.wait(), 30)
                await play(doctor_source, role="doctor")
                await wait_rows(3)
                # Actual unsubscribe/republish, then an actual leave/rejoin.
                result=await doctor.command('republish')
                doctor_publication=SimpleNamespace(sid=result['sid'])
                await receiver_ready(doctor_publication)
                await play(doctor_source, role="doctor")
                await wait_rows(4)
                await patient.disconnect()
                patient, patient_source, patient_track, _ = await publisher("patient")
                await play(patient_source, role="patient")
                rows = await wait_rows(5)
                # Drain every captured frame before the final duplicate check.
                for room in rooms:
                    await room.disconnect()
                for shutdown in callbacks:
                    await shutdown()
                rows = await wait_rows(5)
                self.assertEqual(len(rows), 5, "no duplicate or missing successful segments")
                self.assertEqual(len({r["id"] for r in rows}), 5)
                errors = []
                for row, (role, onset) in zip(rows, expected):
                    self.assertEqual(row["speaker"], role)
                    error = abs(row["start_ts"] - onset)
                    errors.append(error)
                print('Media onset diagnostics', [{'role': row['speaker'], 'planned_onset': onset, 'persisted': row['start_ts'],
                    'signed_error': row['start_ts'] - onset, 'source_queue_onset': queued, 'queue_error': row['start_ts'] - queued}
                    for row, (_, onset), queued in zip(rows, expected, queue_onsets)], 'voice_receipts', voice_receipts, flush=True)
                for index, error in enumerate(errors):
                    self.assertLessEqual(error, 0.250, f"real media onset error segment {index}: {error:.6f}s")
                print(f"LiveKit persisted_onsets={len(errors)} max_error_seconds={max(errors):.6f}")
            finally:
                for room in rooms:
                    await room.disconnect()
                for shutdown in callbacks:
                    await shutdown()
                await agent_room.disconnect()
                for source in sources:
                    await source.aclose()


if __name__ == "__main__":
    unittest.main()
