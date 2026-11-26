"""Process-local provider health circuit; never owns clinical drafts or transcripts."""

import asyncio
from dataclasses import dataclass
import logging
import time

from .base import ProviderError, ProviderUnavailable, QuotaDeferred

logger = logging.getLogger(__name__)


@dataclass
class ProviderAttempt:
    owner: "FailoverLLM"
    inner: object
    provider: str
    started_at: float | None = None
    defer_timeouts: bool = True

    @property
    def limiter_key(self):
        return self.inner.limiter_key

    @property
    def model(self):
        return self.inner.model

    async def complete_json(self, system, user, json_schema):
        self.started_at = self.owner.clock()
        try:
            result = await self.inner.complete_json(system, user, json_schema)
        except (ProviderError, QuotaDeferred) as exc:
            self.owner.record_failure(self, exc)
            if isinstance(exc, QuotaDeferred):
                raise ProviderUnavailable(exc.delay_seconds, reason="provider_quota", http_status=429) from None
            if exc.code == "provider_timeout":
                raise ProviderUnavailable(reason="provider_timeout") from None
            raise
        else:
            self.owner.record_success(self)
            return result

    def record_deadline(self):
        self.owner.record_failure(self, ProviderUnavailable(reason="provider_timeout"))


class FailoverLLM:
    """One shared controller per manager. Each engine attempt binds its own client.

    No clinical request is retried inside this object. The engine reserves each
    actual provider's quota and immediately reschedules on a circuit transition.
    """

    defer_timeouts = True

    def __init__(self, primary, fallback, *, primary_name, fallback_name,
                 failure_threshold=2, probe_interval_sec=60.0, probe_successes=2,
                 probe_timeout_sec=10.0, backoff_max_sec=30.0, batch_size=4,
                 clock=time.monotonic, sleep=asyncio.sleep):
        if (failure_threshold < 1 or probe_successes < 1 or batch_size < 1
                or min(probe_interval_sec, probe_timeout_sec, backoff_max_sec) <= 0):
            raise ValueError("Invalid failover configuration")
        if not callable(getattr(primary, "probe", None)):
            raise ValueError("Primary provider requires a synthetic health probe")
        self.primary, self.fallback = primary, fallback
        self.primary_name, self.fallback_name = primary_name, fallback_name
        self.failure_threshold, self.probe_successes = failure_threshold, probe_successes
        self.probe_interval_sec, self.probe_timeout_sec = probe_interval_sec, probe_timeout_sec
        self.backoff_max_sec, self.batch_size = backoff_max_sec, batch_size
        self.clock, self.sleep = clock, sleep
        self.model = primary.model  # Preserve the existing primary-model API field.
        self.circuit_open = False
        self.primary_failures = self.probe_streak = 0
        self.primary_retry_at = 0.0
        self._primary_error = self._fallback_error = None
        self._probe_task = None
        self._next_probe_at = 0.0
        self._probing = False
        self._closed = False
        self._listeners = set()

    def subscribe(self, callback):
        self._listeners.add(callback)
        return lambda: self._listeners.discard(callback)

    def _changed(self):
        for callback in tuple(self._listeners):
            callback()

    @property
    def limiter_key(self):
        return (self.fallback if self.circuit_open else self.primary).limiter_key

    def select_provider(self):
        if self._closed:
            raise RuntimeError("The failover controller is closed")
        return ProviderAttempt(self, self.fallback if self.circuit_open else self.primary,
                               self.fallback_name if self.circuit_open else self.primary_name)

    async def complete_json(self, system, user, json_schema):
        return await self.select_provider().complete_json(system, user, json_schema)

    def provider_info(self):
        if self.circuit_open:
            return {"provider_active": self.fallback_name,
                    "provider_status": "waiting" if self._fallback_error else "failover",
                    "provider_reason": self._fallback_error or self._primary_error}
        return {"provider_active": self.primary_name,
                "provider_status": "degraded" if self._primary_error else "ok",
                "provider_reason": self._primary_error}

    def _log(self, attempt, code, *, kind="transcript"):
        duration = max(0.0, self.clock() - (attempt.started_at if attempt.started_at is not None else self.clock()))
        logger.info("live_scribe_attempt provider=%s code=%s duration_ms=%.3f circuit=%s kind=%s",
                    attempt.provider, code, duration * 1000,
                    "open" if self.circuit_open else "closed", kind)

    def record_success(self, attempt):
        if attempt.inner is self.primary and not self.circuit_open:
            self.primary_failures = 0
            self._primary_error = None
        elif attempt.inner is self.fallback:
            recovering = self._fallback_error is not None
            self._fallback_error = None
            if recovering:
                self._changed()
        self._log(attempt, "ok")

    def record_failure(self, attempt, exc):
        status = getattr(exc, "http_status", None)
        timeout = getattr(exc, "reason", None) == "provider_timeout" or getattr(exc, "code", None) == "provider_timeout"
        reason = ("provider_timeout" if timeout else "provider_overloaded" if status == 503 else
                  "provider_quota" if status == 429 or isinstance(exc, QuotaDeferred) else "provider_error")
        if attempt.inner is self.primary:
            self._primary_error = reason
            delay = getattr(exc, "delay_seconds", None)
            if delay is not None:
                self.primary_retry_at = max(self.primary_retry_at, self.clock() + delay)
            if not self.circuit_open:
                self.primary_failures = self.primary_failures + 1 if status == 503 or timeout else 0
                if self.primary_failures >= self.failure_threshold:
                    self.circuit_open = True
                    self.probe_streak = 0
                    self._next_probe_at = self.clock() + self.probe_interval_sec
                    self._ensure_probe_loop()
                    self._changed()
        else:
            self._fallback_error = reason
        code = "timeout" if timeout else "http_" + str(status) if status is not None else "provider_error"
        self._log(attempt, code)

    def _ensure_probe_loop(self):
        if not self._closed and (self._probe_task is None or self._probe_task.done()):
            self._probe_task = asyncio.create_task(self._probe_loop())

    async def _probe_loop(self):
        try:
            while self.circuit_open and not self._closed:
                await self.sleep(max(0.0, self._next_probe_at - self.clock(), self.primary_retry_at - self.clock()))
                if self.circuit_open and not self._closed:
                    await self.probe_once()
        except asyncio.CancelledError:
            raise

    async def probe_once(self):
        """No prompt arguments: a probe can never receive a patient's transcript."""
        if (self._closed or not self.circuit_open or self._probing
                or self.clock() < max(self.primary_retry_at, self._next_probe_at)):
            return False
        self._probing = True
        self._next_probe_at = self.clock() + self.probe_interval_sec
        try:
            return await self._probe_once()
        finally:
            self._probing = False

    async def _probe_once(self):
        attempt = ProviderAttempt(self, self.primary, self.primary_name, self.clock())
        try:
            async with asyncio.timeout(self.probe_timeout_sec):
                healthy = await self.primary.probe(timeout_sec=self.probe_timeout_sec)
        except (ProviderError, QuotaDeferred, TimeoutError) as exc:
            self.probe_streak = 0
            delay = getattr(exc, "delay_seconds", None)
            if delay is not None:
                self.primary_retry_at = max(self.primary_retry_at, self.clock() + delay)
            self._log(attempt, "probe_unavailable", kind="probe")
            return False
        except Exception:
            self.probe_streak = 0
            self._log(attempt, "probe_error", kind="probe")
            return False
        self.probe_streak = self.probe_streak + 1 if healthy else 0
        if self.probe_streak >= self.probe_successes:
            self.circuit_open = False
            self.primary_failures = self.probe_streak = 0
            self._primary_error = self._fallback_error = None
            self._changed()
        self._log(attempt, "ok" if healthy else "probe_invalid_response", kind="probe")
        return bool(healthy)

    async def aclose(self):
        if self._closed:
            return
        self._closed = True
        if self._probe_task is not None:
            self._probe_task.cancel()
            await asyncio.gather(self._probe_task, return_exceptions=True)
        await self.primary.aclose()
        await self.fallback.aclose()
