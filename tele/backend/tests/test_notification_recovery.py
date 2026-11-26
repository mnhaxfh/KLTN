"""Mất dịch vụ xác minh phải thử kết nối lại, không coi là khóa tài khoản."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import HTTPException


class NotificationRecoveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_both_socket_endpoints_distinguish_temporary_and_revoked_before_accept(self):
        from app.websocket.notification_socket import notification_ws
        from app.websocket.appointment_socket import appointment_ws
        for module, handler in [('notification_socket', notification_ws), ('appointment_socket', appointment_ws)]:
            for status, expected in [(503, 1013), (504, 1013), (401, 4401), (403, 4401)]:
                ws = AsyncMock()
                factory = Mock(return_value=AsyncMock())
                factory.return_value.__aexit__.return_value = False
                with patch('app.websocket.' + module + '.AsyncSessionLocal', factory), patch(
                    'app.websocket.' + module + '.get_current_user', AsyncMock(side_effect=HTTPException(status, 'test-only'))):
                    await handler(ws, 'demo-token')
                ws.accept.assert_not_awaited()
                ws.close.assert_awaited_once_with(code=expected)

    async def test_monitor_disconnects_socket_without_revoking_session_for_temporary_failure(self):
        from app.services.account_state import account_monitor_tick
        from app.websocket.manager import manager
        for status, expected in [(503, 1013), (401, 4401)]:
            ws = AsyncMock()
            db = AsyncMock()
            db.scalars.return_value = Mock(all=Mock(return_value=[]))
            db.execute.return_value = Mock(all=Mock(return_value=[]))
            factory = Mock(return_value=AsyncMock())
            factory.return_value.__aenter__.return_value = db
            with patch.object(manager, 'tokens', {ws: 'demo-token'}), patch.object(manager, 'active_connections', {'demo': [ws]}), patch(
                'app.services.account_state.AsyncSessionLocal', factory), patch(
                'app.core.dependencies.get_current_user', AsyncMock(side_effect=HTTPException(status, 'test-only'))):
                await account_monitor_tick()
                self.assertEqual(manager.tokens, {})
                self.assertEqual(manager.active_connections, {})
            self.assertEqual(ws.close.await_args.kwargs['code'], expected)

    async def test_authority_monitor_uses_retry_code_but_keeps_media_fail_closed(self):
        from app.services.account_state import _monitor_user
        from app.websocket.manager import manager
        db = AsyncMock()
        db.scalar.return_value = SimpleNamespace(id='demo')
        db.scalars.return_value = Mock(all=Mock(return_value=['demo-call']))
        factory = Mock(return_value=AsyncMock())
        factory.return_value.__aenter__.return_value = db
        for status, expected in [(503, 1013), (401, 4401)]:
            with patch('app.services.account_state.AsyncSessionLocal', factory), patch(
                'app.services.account_state.DentAIClient.get_account_state', AsyncMock(side_effect=HTTPException(status, 'test-only'))), patch.object(
                manager, 'close_user', AsyncMock()) as close, patch('app.services.account_state.revoke_room', AsyncMock()) as revoke:
                await _monitor_user('demo-external')
                close.assert_awaited_once_with('demo', code=expected)
                revoke.assert_awaited_once_with('demo-call', 'account_verification_unavailable')
