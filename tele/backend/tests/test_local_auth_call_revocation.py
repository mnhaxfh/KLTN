"""Thu hồi quyền media đã cấp trước khi chuyển sang chế độ chỉ dùng SSO."""
import asyncio
import gc
import os
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import HTTPException

from app.core.config import settings
from app.core.dependencies import get_current_user
from app.core.security import create_access_token
from app.models.user import User
from app.models.video_call_log import VideoCallLog
from app.services.account_state import account_monitor_tick
from app.services.dentai_client import AccountStateResponse, DentAIClient
from tests import test_account_state as account_state_tests


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Cần PostgreSQL kiểm thử riêng")
class LocalCallPolicyTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.fixture = account_state_tests.AccountStatePostgresTests()
        self.addCleanup(self.fixture.doCleanups)
        await self.fixture.asyncSetUp()
        self.addAsyncCleanup(self.fixture.asyncTearDown)
        self.room_name = "sec01-policy-" + uuid4().hex
        self.log_id = await self.fixture.add_log(self.room_name)

    async def log(self):
        async with self.fixture.factory() as db:
            return await db.get(VideoCallLog, self.log_id)

    def authority(self):
        async def snapshot(external_id):
            return AccountStateResponse(external_user_id=external_id, version=0, active=True,
                                        role="patient" if external_id == self.fixture.external_id else "doctor")
        return patch.object(DentAIClient, "get_account_state", side_effect=snapshot)

    async def test_switch_to_sso_only_revokes_existing_local_doctor_call(self):
        with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False), self.authority(), patch(
            "app.services.account_state.close_room", AsyncMock()
        ) as close:
            async with self.fixture.factory() as db:
                with self.assertRaises(HTTPException) as error:
                    await get_current_user(create_access_token(str(self.fixture.doctor_id), "doctor"), db)
                self.assertEqual(error.exception.status_code, 401)
            await account_monitor_tick()
            close.assert_awaited_once_with(self.room_name)
        log = await self.log()
        self.assertIsNotNone(log.ended_at)
        self.assertEqual(log.end_reason, "participant_identity_not_allowed")

    async def test_call_with_two_local_users_is_not_missed_by_external_id_monitor(self):
        async with self.fixture.factory() as db:
            patient = await db.get(User, self.fixture.patient_id)
            patient.identity_source, patient.external_user_id = "local", None
            await db.commit()
        with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False), self.authority() as authority, patch(
            "app.services.account_state.close_room", AsyncMock()
        ) as close:
            await account_monitor_tick()
            authority.assert_not_awaited()
            close.assert_awaited_once_with(self.room_name)
        self.assertIsNotNone((await self.log()).ended_at)

    async def test_managed_participants_keep_their_existing_call(self):
        await self.fixture.link_original_doctor()
        with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False), self.authority(), patch(
            "app.services.account_state.close_room", AsyncMock()
        ) as close:
            await account_monitor_tick()
            close.assert_not_awaited()
        self.assertIsNone((await self.log()).revoked_at)
        self.assertIsNone((await self.log()).ended_at)

    async def test_explicit_test_opt_in_preserves_allowed_local_call(self):
        with patch.multiple(settings, APP_ENV="test", TELE_LOCAL_AUTH_ENABLED=True), self.authority(), patch(
            "app.services.account_state.close_room", AsyncMock()
        ) as close:
            await account_monitor_tick()
            close.assert_not_awaited()
        self.assertIsNone((await self.log()).ended_at)

    async def test_incomplete_managed_identity_also_revokes_existing_media(self):
        async with self.fixture.factory() as db:
            doctor = await db.get(User, self.fixture.doctor_id)
            doctor.identity_source, doctor.external_user_id = "dentai", "   "
            await db.commit()
        with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False), self.authority() as authority, patch(
            "app.services.account_state.close_room", AsyncMock()
        ) as close:
            await account_monitor_tick()
            close.assert_awaited_once_with(self.room_name)
            self.assertEqual([call.args[0] for call in authority.await_args_list], [self.fixture.external_id])
        self.assertEqual((await self.log()).end_reason, "participant_identity_not_allowed")

    async def test_failed_close_is_durable_and_retries_even_if_policy_is_relaxed(self):
        with self.authority():
            with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False), patch(
                "app.services.account_state.close_room", AsyncMock(side_effect=OSError("LiveKit tạm mất kết nối"))
            ):
                await account_monitor_tick()
            log = await self.log()
            self.assertIsNotNone(log.revoked_at)
            self.assertIsNone(log.ended_at)
            self.assertEqual(log.end_reason, "participant_identity_not_allowed")
            # Fixture trở lại chế độ test cho local; quyết định đã lưu vẫn phải hoàn tất.
            with patch("app.services.account_state.close_room", AsyncMock()) as close:
                await account_monitor_tick()
                close.assert_awaited_once_with(self.room_name)
        log = await self.log()
        self.assertIsNotNone(log.ended_at)
        self.assertEqual(log.end_reason, "participant_identity_not_allowed")

    @unittest.skipUnless(os.getenv("LIVEKIT_LOCK_TEST_URL"), "Cần LiveKit thật với room.auto_create=false")
    async def test_real_existing_local_call_disconnects_and_cached_token_cannot_rejoin(self):
        from livekit import rtc
        from app.utils.livekit_client import close_room, ensure_room, generate_token, room_exists
        room = rtc.Room()
        with patch.object(settings, "LIVEKIT_URL", os.environ["LIVEKIT_LOCK_TEST_URL"]):
            try:
                await ensure_room(self.room_name)
                token = generate_token(self.room_name, "doctor:" + str(self.fixture.doctor_id), "Kiểm thử local")
                await asyncio.wait_for(room.connect(settings.LIVEKIT_URL, token), 15)
                disconnected = asyncio.Event()
                room.on("disconnected", lambda *args: disconnected.set())
                with patch.multiple(settings, APP_ENV="production", TELE_LOCAL_AUTH_ENABLED=False), self.authority():
                    await account_monitor_tick()
                await asyncio.wait_for(disconnected.wait(), 10)
                self.assertFalse(await room_exists(self.room_name))
                self.assertIsNotNone((await self.log()).ended_at)
                with self.assertRaises(rtc.ConnectError):
                    await asyncio.wait_for(room.connect(settings.LIVEKIT_URL, token), 15)
            finally:
                await room.disconnect()
                if await room_exists(self.room_name):
                    await close_room(self.room_name)
                gc.collect()
                await asyncio.sleep(1)
