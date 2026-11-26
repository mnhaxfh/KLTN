"""Fault injection thật: SDK/model/HTTP/DB, chỉ giữ decoder bằng barrier."""
import asyncio
import os
import threading
import unittest
import wave
from types import SimpleNamespace
from unittest.mock import patch
import httpx
import numpy as np
from livekit import rtc, api
from test_transcript_livekit import complete_synthetic_phrase


@unittest.skipUnless(os.getenv('TRANSCRIPT_E2E_ISOLATED') == '1', 'Requires isolated real media stack')
class BackpressureLiveKitTests(unittest.IsolatedAsyncioTestCase):
    async def test_overflow_recovers_same_publication_and_persists_one_gap(self):
        import agent_worker as agent
        async with httpx.AsyncClient(base_url=os.environ['BACKEND_API_URL'], timeout=10) as client:
            async with asyncio.timeout(30):
                while True:
                    try:
                        result = await client.get('/test/context')
                        result.raise_for_status()
                        context = result.json()
                        break
                    except httpx.TransportError:
                        await asyncio.sleep(0.1)

            def token(identity):
                return api.AccessToken(os.environ['LIVEKIT_API_KEY'], os.environ['LIVEKIT_API_SECRET']).with_identity(identity).with_grants(
                    api.VideoGrants(room_join=True, room=context['room_name'])).to_jwt()

            agent_room, doctor = rtc.Room(), rtc.Room()
            callbacks, inboxes = [], []
            entered, release = asyncio.Event(), threading.Event()
            loop = asyncio.get_running_loop()
            process = agent._process_audio_batch
            first = True

            def blocked(pipeline, batch):
                nonlocal first
                if first:
                    first = False
                    loop.call_soon_threadsafe(entered.set)
                    if not release.wait(60):
                        raise TimeoutError('bounded decoder injection')
                return process(pipeline, batch)

            original_inbox = agent._AudioInbox
            class ObservedInbox(original_inbox):
                def __init__(self):
                    super().__init__()
                    inboxes.append(self)

            async def connect(**kwargs):
                await agent_room.connect(os.environ['LIVEKIT_URL'], token('agent:synthetic'))
            ctx = SimpleNamespace(room=agent_room, connect=connect, add_shutdown_callback=callbacks.append)
            source = rtc.AudioSource(16000, 1)
            try:
                with patch.object(agent, '_process_audio_batch', side_effect=blocked), patch.object(agent, '_AudioInbox', ObservedInbox):
                    await agent.entrypoint(ctx)
                    await doctor.connect(os.environ['LIVEKIT_URL'], token('doctor:' + context['doctor_id']))
                    track = rtc.LocalAudioTrack.create_audio_track('synthetic-backpressure', source)
                    publication = await doctor.local_participant.publish_track(track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
                    with wave.open(os.environ['TRANSCRIPT_TEST_SPEECH_WAV']) as reader:
                        pcm = np.frombuffer(reader.readframes(reader.getnframes()), dtype=np.int16)
                        audio = agent.resample_to_16k(pcm, reader.getframerate())
                    phrase, _ = complete_synthetic_phrase(audio)
                    data = np.zeros(36 * 16000, dtype=np.float32)
                    data[2*16000:2*16000+len(phrase)] = phrase

                    async def play(values):
                        for offset in range(0, len(values), 320):
                            pcm = (values[offset:offset+320] * 32767).astype(np.int16)
                            await source.capture_frame(rtc.AudioFrame(pcm.tobytes(), 16000, 1, len(pcm)))
                        await source.wait_for_playout()

                    await play(data)
                    await asyncio.wait_for(entered.wait(), 3)
                    self.assertTrue(inboxes[0].overloaded)
                    self.assertLessEqual(inboxes[0].peak_buffered_ns, 30_000_000_000)
                    gaps = (await client.get('/test/gaps')).json()
                    self.assertEqual(len(gaps), 1)
                    self.assertGreater(gaps[0]['dropped_frames'], 0)
                    release.set()
                    async with asyncio.timeout(20):
                        while inboxes[0].buffered_seconds > 15:
                            await asyncio.sleep(0.01)
                    original_sid = publication.sid
                    await play(np.concatenate([np.zeros(16000), phrase, np.zeros(16000)]))
                    async with asyncio.timeout(20):
                        while True:
                            rows = (await client.get('/test/results')).json()
                            gaps = (await client.get('/test/gaps')).json()
                            if len(rows) >= 2 and gaps and gaps[0]['recovered']:
                                break
                            await asyncio.sleep(0.1)
                    self.assertEqual(publication.sid, original_sid)
                    self.assertEqual(len(rows), 2)
                    self.assertEqual(len({row['id'] for row in rows}), 2)
                    self.assertTrue(all(row['speaker'] == 'doctor' for row in rows))
                    self.assertGreater(rows[1]['start_ts'] - rows[0]['start_ts'], 30)
                    self.assertEqual(len(gaps), 1)
                    self.assertEqual(gaps[0]['gap_count'], 1)
                    print('Real backpressure recovered same publication; segments=2, gaps=1, buffered_ns<=30000000000', flush=True)
            finally:
                release.set()
                await doctor.disconnect()
                for shutdown in callbacks:
                    await shutdown()
                await agent_room.disconnect()
                await source.aclose()
