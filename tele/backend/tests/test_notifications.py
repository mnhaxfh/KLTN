import hashlib
import hmac
import json
import os
import time
import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI
from sqlalchemy import select

from app.api.notification import router as public_router
from app.api.notification_bridge import router as native_router
from app.core.config import settings
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.notification import Notification
from app.models.user import User, UserRole
from app.repositories.notification_repository import NotificationRepository
from tests import test_webhook_outbox as fixtures


@unittest.skipUnless(os.getenv("ACCOUNT_LOCK_TEST_DATABASE_URL"), "Requires isolated PostgreSQL")
class SharedNotificationTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = fixtures.WebhookOutboxTests.asyncSetUp
    asyncTearDown = fixtures.WebhookOutboxTests.asyncTearDown

    async def app_client(self):
        app=FastAPI();app.include_router(native_router);app.include_router(public_router)
        async def session():
            async with self.factory() as db:yield db
        async def user():
            async with self.factory() as db:return await db.get(User,self.patient_id)
        app.dependency_overrides[get_db]=session
        app.dependency_overrides[get_current_user]=user
        return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://test")

    def signed(self, action="list", **changes):
        body=json.dumps({"external_user_id":"dentai_patient","security_version":0,"role":"patient","action":action,**changes}).encode()
        timestamp=str(int(time.time()))
        signature=hmac.new(settings.TELEMEDICINE_WEBHOOK_SECRET.encode(),b"notifications.native\n"+timestamp.encode()+b"."+body,hashlib.sha256).hexdigest()
        return {"content":body,"headers":{"Content-Type":"application/json","X-Notification-Time":timestamp,"X-Notification-Signature":signature}}

    async def seed(self, count=1):
        async with self.factory() as db:
            rows=[Notification(user_id=self.patient_id,title="Own",type="APPOINTMENT") for _ in range(count)]
            foreign=Notification(user_id=self.doctor_id,title="Foreign",type="SYSTEM")
            db.add_all(rows+[foreign]);await db.commit()
            return rows[0].id,foreign.id

    async def test_native_lists_all_unread_and_reads_only_owner(self):
        own,foreign=await self.seed(25)
        async with await self.app_client() as client:
            listed=await client.post("/integrations/dentai/notifications",**self.signed(limit=20))
            self.assertEqual(listed.status_code,200,listed.text)
            self.assertEqual(listed.json()["unread_count"],25)
            self.assertEqual(len(listed.json()["results"]),20)
            for uid,expected in [(foreign,404),(own,200),(own,200)]:
                response=await client.post("/integrations/dentai/notifications",**self.signed("read",notification_id=str(uid)))
                self.assertEqual(response.status_code,expected,response.text)
            readall=await client.post("/integrations/dentai/notifications",**self.signed("read_all"))
            self.assertEqual(readall.json()["updated_count"],24)
            self.assertEqual((await client.post("/integrations/dentai/notifications",**self.signed("read_all"))).json()["updated_count"],0)
        async with self.factory() as db:
            self.assertFalse((await db.get(Notification,foreign)).is_read)

    async def test_native_requires_signature_and_current_state(self):
        await self.seed()
        async with await self.app_client() as client:
            unsigned=await client.post("/integrations/dentai/notifications",json={"action":"list"})
            self.assertEqual(unsigned.status_code,401)
            for changes in [{"security_version":1},{"role":"doctor"}]:
                response=await client.post("/integrations/dentai/notifications",**self.signed(**changes))
                self.assertEqual(response.status_code,403)
            bad=self.signed();bad["headers"]["X-Notification-Signature"]="invalid"
            self.assertEqual((await client.post("/integrations/dentai/notifications",**bad)).status_code,401)
            async with self.factory() as db:
                user=await db.get(User,self.patient_id);user.is_active=False;await db.commit()
            self.assertEqual((await client.post("/integrations/dentai/notifications",**self.signed())).status_code,403)

    async def test_linked_public_inbox_and_reads_delegate_with_bound_identity(self):
        remote={"results":[{"id":17,"source":"dentai","title":"Web","message":"Shared","link":"/history/",
            "kind":"share","level":"warning","is_read":False,"created_at":"2026-10-15T10:00:00+07:00"}],"unread_count":45,"sync_pending":False}
        with patch("app.services.dentai_client.DentAIClient.shared_notifications",AsyncMock(return_value=remote)) as fetch:
            async with await self.app_client() as client:
                response=await client.get("/notifications/inbox")
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(response.json()["unread_count"],45)
                self.assertEqual(response.json()["results"][0]["id"],"dentai:17")
                self.assertEqual(response.json()["results"][0]["kind"],"share")
                self.assertEqual(response.json()["results"][0]["level"],"warning")
                self.assertEqual(fetch.call_args.args[0].external_user_id,"dentai_patient")
                fetch.return_value={"updated_count":1}
                response=await client.put("/notifications/read",json={"notification_id":"dentai:17"})
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(fetch.call_args.kwargs["notification_id"],"17")
                self.assertEqual((await client.put("/notifications/read",json={"notification_id":"bad"})).status_code,422)

    async def test_native_accounts_keep_local_inbox_and_reject_foreign_notifications(self):
        own,foreign=await self.seed(25)
        async with self.factory() as db:
            user=await db.get(User,self.patient_id);user.identity_source=None;user.external_user_id=None;await db.commit()
        with patch("app.services.dentai_client.DentAIClient.shared_notifications",AsyncMock()) as fetch:
            async with await self.app_client() as client:
                response=await client.get("/notifications/inbox")
                self.assertEqual(response.status_code,200,response.text)
                self.assertEqual(response.json()["unread_count"],25)
                self.assertEqual((await client.put("/notifications/read",json={"notification_id":str(foreign)})).status_code,404)
                self.assertEqual((await client.put("/notifications/read",json={"notification_id":str(own)})).status_code,200)
                self.assertEqual((await client.get("/notifications?limit=-1")).status_code,422)
            fetch.assert_not_awaited()
