import asyncio
import importlib
import os
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

os.environ.update(
    LIVEKIT_URL="ws://synthetic.invalid",
    LIVEKIT_API_KEY="synthetic",
    LIVEKIT_API_SECRET="synthetic",
    BACKEND_API_URL="http://synthetic.invalid",
    INTERNAL_API_SECRET="synthetic",
    SHERPA_MODEL_DIR="/synthetic",
)
agent = importlib.import_module("agent_worker")


class AgentLifecycleTests(unittest.IsolatedAsyncioTestCase):
    async def context(self, *, subscribed_on_connect=False):
        handlers = {}
        callbacks = []
        participant = SimpleNamespace(
            identity="doctor:" + str(uuid4()), track_publications={}
        )
        track = SimpleNamespace(kind=agent.rtc.TrackKind.KIND_AUDIO)
        publication = SimpleNamespace(sid="audio-1", track=track)
        participant.track_publications[publication.sid] = publication

        def on(name):
            def register(handler):
                handlers[name] = handler
                return handler

            return register

        room = SimpleNamespace(
            name="appointment-" + str(uuid4()), remote_participants={}, on=on
        )

        async def connect(**kwargs):
            room.remote_participants["doctor"] = participant
            if subscribed_on_connect and "track_subscribed" in handlers:
                handlers["track_subscribed"](track, publication, participant)

        return (
            SimpleNamespace(
                room=room,
                connect=AsyncMock(side_effect=connect),
                add_shutdown_callback=callbacks.append,
            ),
            handlers,
            callbacks,
            track,
            publication,
            participant,
        )

    async def test_subscription_during_connect_is_handled_once_and_shutdown_closes_tasks(
        self,
    ):
        ctx, handlers, callbacks, track, publication, participant = await self.context(
            subscribed_on_connect=True
        )
        started = asyncio.Event()
        stopped = asyncio.Event()

        async def consume(*args):
            started.set()
            try:
                await asyncio.Event().wait()
            finally:
                stopped.set()

        client = SimpleNamespace(aclose=AsyncMock())
        with (
            patch.object(agent.httpx, "AsyncClient", return_value=client),
            patch.object(
                agent, "handle_participant_audio", side_effect=consume
            ) as consume_mock,
        ):
            await agent.entrypoint(ctx)
            await asyncio.sleep(0)
            self.assertTrue(
                started.is_set(), "Track subscribed during connect must not be missed"
            )
            handlers["track_subscribed"](track, publication, participant)
            await asyncio.sleep(0)
            self.assertEqual(
                consume_mock.call_count,
                1,
                "Existing-track scan and event must deduplicate",
            )
            self.assertEqual(len(callbacks), 1)
            await callbacks[0]()
            self.assertTrue(stopped.is_set())
            client.aclose.assert_awaited_once()

    async def test_already_subscribed_audio_is_scanned_and_unsupported_role_ignored(
        self,
    ):
        ctx, handlers, callbacks, track, publication, participant = await self.context()
        with (
            patch.object(
                agent.httpx,
                "AsyncClient",
                return_value=SimpleNamespace(aclose=AsyncMock()),
            ),
            patch.object(
                agent, "handle_participant_audio", new_callable=AsyncMock
            ) as consume,
        ):
            await agent.entrypoint(ctx)
            await asyncio.sleep(0)
            self.assertEqual(consume.await_count, 1)
            unknown = SimpleNamespace(identity="agent:" + str(uuid4()))
            handlers["track_subscribed"](
                track, SimpleNamespace(sid="agent-audio"), unknown
            )
            await asyncio.sleep(0)
            self.assertEqual(consume.await_count, 1)
            for callback in callbacks:
                await callback()

    async def test_push_failure_does_not_log_clinical_text_or_credentials(self):
        client = SimpleNamespace(
            post=AsyncMock(
                side_effect=RuntimeError("synthetic-secret-and-clinical-content")
            )
        )
        segment = {
            "room_name": "synthetic-room",
            "speaker": "patient",
            "text": "synthetic-private-patient-text",
            "start_ts": 0.0,
            "end_ts": 1.0,
        }
        with self.assertLogs("stt-agent", level="WARNING") as logs:
            await agent.push_transcript_segment(client, segment)
        text = " ".join(logs.output)
        self.assertNotIn(segment["text"], text)
        self.assertNotIn("synthetic-secret-and-clinical-content", text)

    async def test_connect_failure_closes_client_and_shutdown_is_idempotent(self):
        ctx, _, callbacks, *_ = await self.context()
        ctx.connect.side_effect = ConnectionError("synthetic connection failure")
        client = SimpleNamespace(aclose=AsyncMock())
        with patch.object(agent.httpx, "AsyncClient", return_value=client):
            with self.assertRaises(ConnectionError):
                await agent.entrypoint(ctx)
            await callbacks[0]()
            client.aclose.assert_awaited_once()

    async def test_unsubscribe_and_disconnect_stop_audio_before_client_closes(self):
        for event in ("track_unsubscribed", "participant_disconnected"):
            with self.subTest(event=event):
                (
                    ctx,
                    handlers,
                    callbacks,
                    track,
                    publication,
                    participant,
                ) = await self.context()
                stopped = asyncio.Event()

                async def consume(*args):
                    try:
                        await asyncio.Event().wait()
                    finally:
                        stopped.set()

                client = SimpleNamespace(aclose=AsyncMock())
                with (
                    patch.object(agent.httpx, "AsyncClient", return_value=client),
                    patch.object(
                        agent, "handle_participant_audio", side_effect=consume
                    ),
                ):
                    await agent.entrypoint(ctx)
                    await asyncio.sleep(0)
                    if event == "track_unsubscribed":
                        handlers[event](track, publication, participant)
                    else:
                        handlers[event](participant)
                    await callbacks[0]()
                    self.assertTrue(stopped.is_set())
                    client.aclose.assert_awaited_once()

    async def test_audio_stream_is_closed_when_consumer_is_cancelled(self):
        started = asyncio.Event()

        class Stream:
            aclose = AsyncMock()

            def __aiter__(self):
                return self

            async def __anext__(self):
                started.set()
                await asyncio.Event().wait()

        stream = Stream()
        participant = SimpleNamespace(identity="doctor:" + str(uuid4()))
        with (
            patch.object(agent, "SpeakerPipeline"),
            patch.object(agent.rtc, "AudioStream", return_value=stream),
        ):
            task = asyncio.create_task(
                agent.handle_participant_audio(
                    None, participant, "synthetic-room", None
                )
            )
            await asyncio.wait_for(started.wait(), timeout=2)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            stream.aclose.assert_awaited_once()

    async def test_resubscribe_same_publication_while_previous_task_is_cancelling(self):
        ctx, handlers, callbacks, track, publication, participant = await self.context()
        stopped = []

        async def consume(*args):
            try:
                await asyncio.Event().wait()
            finally:
                stopped.append(True)

        client = SimpleNamespace(aclose=AsyncMock())
        with (
            patch.object(agent.httpx, "AsyncClient", return_value=client),
            patch.object(
                agent, "handle_participant_audio", side_effect=consume
            ) as mocked,
        ):
            await agent.entrypoint(ctx)
            await asyncio.sleep(0)
            handlers["track_unsubscribed"](track, publication, participant)
            handlers["track_subscribed"](track, publication, participant)
            await asyncio.sleep(0)
            self.assertEqual(mocked.call_count, 2)
            await callbacks[0]()
            self.assertEqual(len(stopped), 2)
            client.aclose.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
