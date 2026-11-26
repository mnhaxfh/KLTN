"""Token Tele phải dùng được cho phiên 6 giờ mà không cần cơ sở dữ liệu."""
import unittest
import os
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from app.core.config import Settings, settings
from app.core.security import create_access_token, decode_access_token


class SessionLifetimeTests(unittest.TestCase):
    def test_environment_override_is_the_effective_lifetime(self):
        for minutes in (60, 360):
            with self.subTest(minutes=minutes), patch.dict(os.environ, ACCESS_TOKEN_EXPIRE_MINUTES=str(minutes)):
                effective = Settings(_env_file=None).ACCESS_TOKEN_EXPIRE_MINUTES
                self.assertEqual(effective, minutes)
                with patch.object(settings, "ACCESS_TOKEN_EXPIRE_MINUTES", effective):
                    before = datetime.now(timezone.utc).timestamp()
                    claims = decode_access_token(create_access_token("test-user", "patient", 7))
                self.assertAlmostEqual(claims["exp"] - before, minutes * 60, delta=2)

    def test_default_access_token_lasts_six_hours(self):
        lifetime = Settings.model_fields["ACCESS_TOKEN_EXPIRE_MINUTES"].default
        self.assertEqual(lifetime, 360)
        with patch.object(settings, "ACCESS_TOKEN_EXPIRE_MINUTES", lifetime):
            before = datetime.now(timezone.utc).timestamp()
            claims = decode_access_token(create_access_token("test-user", "patient", 7))
            after = datetime.now(timezone.utc).timestamp()
        self.assertGreaterEqual(claims["exp"], before + timedelta(hours=6).total_seconds() - 1)
        self.assertLessEqual(claims["exp"], after + timedelta(hours=6).total_seconds())
        self.assertEqual(claims["sub"], "test-user")
        self.assertEqual(claims["sv"], 7)
