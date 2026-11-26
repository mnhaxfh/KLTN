"""Process-wide request budgets; v1 intentionally requires one backend process."""

import math
import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class Admission:
    delay: float
    reason: Literal["quota", "provider"] | None = None


class ProcessRateLimiter:
    def __init__(self, rpm_budget: int, *, clock: Callable[[], float] = time.monotonic) -> None:
        if isinstance(rpm_budget, bool) or not isinstance(rpm_budget, int) or rpm_budget <= 0:
            raise ValueError("RPM budget must be a positive integer")
        self.rpm_budget = rpm_budget
        self._clock = clock
        self._requests: dict[str, deque[float]] = defaultdict(deque)
        self._cooldowns: dict[str, float] = {}
        self._provider_cooldowns: dict[str, float] = {}
        self._lock = threading.Lock()

    def try_acquire(self, key: str) -> float:
        """Return wait seconds, or reserve one actual HTTP attempt and return zero."""
        return self.acquire(key).delay

    def acquire(self, key: str) -> Admission:
        """Reserve as before, exposing the reason for a denied admission."""
        return self._admission(key, reserve=True)

    def peek(self, key: str) -> Admission:
        """Inspect current shared waits without reserving an HTTP attempt."""
        return self._admission(key, reserve=False)

    def _admission(self, key: str, *, reserve: bool) -> Admission:
        with self._lock:
            now = self._clock()
            requests = self._requests[key]
            while requests and now - requests[0] >= 60.0:
                requests.popleft()
            delay = max(0.0, self._cooldowns.get(key, 0.0) - now)
            if len(requests) >= self.rpm_budget:
                delay = max(delay, requests[0] + 60.0 - now)
            provider_delay = max(0.0, self._provider_cooldowns.get(key, 0.0) - now)
            if provider_delay > 0 and provider_delay >= delay:
                return Admission(provider_delay, "provider")
            if delay > 0:
                return Admission(delay, "quota")
            if reserve:
                requests.append(now)
            return Admission(0.0)

    def provider_delay(self, key: str) -> float:
        """Read health cooldown without reserving or miscounting it as quota."""
        with self._lock:
            return max(0.0, self._provider_cooldowns.get(key, 0.0) - self._clock())

    def defer(self, key: str, delay: float, *, reason: Literal["quota", "provider"] = "quota") -> None:
        """Apply a provider cooldown to every room using the same credential."""
        if not math.isfinite(delay) or delay < 0 or reason not in {"quota", "provider"}:
            raise ValueError("Cooldown must be finite and nonnegative")
        with self._lock:
            cooldowns = self._provider_cooldowns if reason == "provider" else self._cooldowns
            cooldowns[key] = max(cooldowns.get(key, 0.0), self._clock() + delay)


_process_limiter: ProcessRateLimiter | None = None
_process_lock = threading.Lock()


def get_process_limiter(rpm_budget: int) -> ProcessRateLimiter:
    """Never create per-room budgets or split a process budget on config mismatch."""
    global _process_limiter
    if isinstance(rpm_budget, bool) or not isinstance(rpm_budget, int) or rpm_budget <= 0:
        raise ValueError("RPM budget must be a positive integer")
    with _process_lock:
        if _process_limiter is None:
            _process_limiter = ProcessRateLimiter(rpm_budget)
        elif _process_limiter.rpm_budget != rpm_budget:
            raise ValueError("Process scribe RPM budget was already configured differently")
        return _process_limiter
