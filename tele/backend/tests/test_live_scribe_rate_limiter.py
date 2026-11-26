"""Deterministic process-wide budgeting tests without sleeps or providers."""

import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from app.services.live_scribe.rate_limiter import ProcessRateLimiter, get_process_limiter


class RateLimiterTests(unittest.TestCase):
    def setUp(self):
        self.now = 100.0
        self.limiter = ProcessRateLimiter(2, clock=lambda: self.now)

    def test_two_rooms_share_the_same_provider_budget(self):
        self.assertEqual(self.limiter.try_acquire("provider:key-a"), 0)
        self.assertEqual(self.limiter.try_acquire("provider:key-a"), 0)
        self.assertEqual(self.limiter.try_acquire("provider:key-a"), 60)
        self.now += 30
        self.assertEqual(self.limiter.try_acquire("provider:key-a"), 30)
        self.now += 30
        self.assertEqual(self.limiter.try_acquire("provider:key-a"), 0)

    def test_different_credentials_have_independent_budgets(self):
        self.limiter.try_acquire("provider:key-a")
        self.limiter.try_acquire("provider:key-a")
        self.assertEqual(self.limiter.try_acquire("provider:key-b"), 0)
        self.assertEqual(self.limiter.try_acquire("other-provider:key-a"), 0)

    def test_failed_reservations_do_not_consume_a_future_slot(self):
        self.limiter.try_acquire("key")
        self.limiter.try_acquire("key")
        for _ in range(20):
            self.assertEqual(self.limiter.try_acquire("key"), 60)
        self.now += 60
        self.assertEqual(self.limiter.try_acquire("key"), 0)
        self.assertEqual(self.limiter.try_acquire("key"), 0)
        self.assertEqual(self.limiter.try_acquire("key"), 60)

    def test_shared_cooldown_is_not_shortened_by_another_room(self):
        self.limiter.defer("key", 90)
        self.limiter.defer("key", 10)
        self.assertEqual(self.limiter.try_acquire("key"), 90)
        self.now += 80
        self.assertEqual(self.limiter.try_acquire("key"), 10)
        self.now += 10
        self.assertEqual(self.limiter.try_acquire("key"), 0)

    def test_quota_and_cooldown_use_the_later_deadline(self):
        self.limiter.try_acquire("key")
        self.limiter.try_acquire("key")
        self.limiter.defer("key", 15)
        self.assertEqual(self.limiter.try_acquire("key"), 60)
        self.limiter.defer("key", 95)
        self.assertEqual(self.limiter.try_acquire("key"), 95)

    def test_concurrent_threads_cannot_over_reserve(self):
        with ThreadPoolExecutor(max_workers=8) as executor:
            results = list(executor.map(lambda _: self.limiter.try_acquire("key"), range(50)))
        self.assertEqual(results.count(0), 2)
        self.assertTrue(all(delay in (0, 60) for delay in results))

    def test_invalid_budget_and_cooldown_rejected(self):
        for budget in (0, -1, 2.5, True):
            with self.subTest(budget=budget), self.assertRaises(ValueError):
                ProcessRateLimiter(budget)
        for delay in (-1, float("nan"), float("inf")):
            with self.subTest(delay=delay), self.assertRaises(ValueError):
                self.limiter.defer("key", delay)

    def test_process_singleton_is_shared_and_config_mismatch_fails(self):
        with patch("app.services.live_scribe.rate_limiter._process_limiter", None):
            first = get_process_limiter(3)
            self.assertIs(first, get_process_limiter(3))
            with self.assertRaises(ValueError):
                get_process_limiter(4)
            with self.assertRaises(ValueError):
                get_process_limiter(True)
