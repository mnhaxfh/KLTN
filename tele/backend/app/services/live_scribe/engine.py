"""Serialized, debounced drafting with alias grounding and deferred quota work."""

import asyncio
import logging
import random
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from collections.abc import Sequence

from pydantic import ValidationError

from .config import ScribeConfig
from .grounding import ground_update, make_aliases
from .llm.base import LLMClient, ProviderError, ProviderUnavailable, QuotaDeferred
from .prompts import SYSTEM_PROMPT, build_user_prompt
from .rate_limiter import ProcessRateLimiter, get_process_limiter
from .schema import (
    FIELD_NAMES, ClinicalDraft, DraftItem, ScribeSnapshot,
    TranscriptSegment, changed_fields, response_schema,
)
from .validation import parse_update
from .suggestions import filter_suggestions, is_doctor_question, is_low_value_batch

logger = logging.getLogger(__name__)
UpdateCallback = Callable[[ScribeSnapshot], Awaitable[None]]


@dataclass
class _Generation:
    failures: int = 0


class ScribeVersionConflict(ValueError):
    """An explicit doctor edit was based on a stale public snapshot."""


class ScribeResumeUnavailable(ValueError):
    """Explicit resume requires a capped, non-final draft."""


class ScribeEngine:
    """One engine per room, sharing the process-wide provider limiter.

    Input is already persisted transcript data. This class owns no database or
    request session. `flush`/`finalize` can return waiting_quota/waiting_provider; pending work
    remains queued and a timer resumes it without blocking transcript ingest.
    """

    def __init__(
        self, llm: LLMClient, *, config: ScribeConfig | None = None,
        limiter: ProcessRateLimiter | None = None,
        on_update: UpdateCallback | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        jitter: Callable[[], float] = random.random,
    ):
        self.llm = llm
        self.config = config or ScribeConfig()
        self.limiter = limiter if limiter is not None else get_process_limiter(self.config.rpm_budget)
        self.on_update = on_update
        self._clock, self._sleep, self._jitter = clock, sleep, jitter
        self._snapshot = ScribeSnapshot()
        self._segments: list[TranscriptSegment] = []
        self._seen = set()
        self._worker: asyncio.Task | None = None
        self._timer: asyncio.Task | None = None
        self._timer_reason: str | None = None
        self._job: _Generation | None = None
        self._last_started: float | None = None
        self._last_provider_key: str | None = None
        self._last_attempt_end = 0
        self._quota_failures = 0
        self._provider_failures = 0
        self._deferred_since: float | None = None
        self._refresh_epoch = 0
        self._processed_refresh_epoch = 0
        self._closed = False
        self._update_lock = asyncio.Lock()
        self._notification_lock = asyncio.Lock()
        self._finalize_lock = asyncio.Lock()
        self._route_changed_pending = False
        subscribe = getattr(llm, "subscribe", None)
        self._unsubscribe_provider = subscribe(self._provider_changed) if callable(subscribe) else None

    def _provider_changed(self):
        if not self._closed:
            self._route_changed_pending = True
            if (self._worker is None or self._worker.done()) and self._has_work():
                self._schedule(0.0, "route")

    @property
    def snapshot(self) -> ScribeSnapshot:
        return self._snapshot.model_copy(deep=True)

    @property
    def state(self) -> ClinicalDraft:
        return self.snapshot.draft

    @property
    def transcript(self) -> list[TranscriptSegment]:
        return [segment.model_copy(deep=True) for segment in self._segments]

    @property
    def pending_count(self) -> int:
        return len(self._segments) - self._snapshot.processed_count

    @property
    def locked_fields(self) -> frozenset[str]:
        return frozenset(self._snapshot.locked_fields)

    @property
    def idle(self) -> bool:
        return (self._worker is None and self._timer is None and not self._has_work())

    async def restore(self, snapshot: ScribeSnapshot, segments: Sequence[TranscriptSegment]):
        """Rehydrate a pristine engine; caller supplies the processed prefix first."""
        if self._segments or self._worker is not None or self._snapshot.version:
            raise RuntimeError("Restore requires a pristine engine")
        restored = [TranscriptSegment.model_validate(item).model_copy(deep=True) for item in segments]
        if len({item.id for item in restored}) != len(restored) or snapshot.processed_count > len(restored):
            raise ValueError("Invalid restored transcript cursor")
        self._segments = restored
        self._seen = {item.id for item in restored}
        self._snapshot = snapshot.model_copy(deep=True)
        if snapshot.deferral_started_at:
            elapsed = max(snapshot.deferral_elapsed_sec, (
                datetime.now(timezone.utc) - snapshot.deferral_started_at).total_seconds(), 0)
            self._deferred_since = self._clock() - elapsed
        await self._transition(
            final=snapshot.final and self.pending_count == 0,
            status="listening" if snapshot.status == "thinking" else snapshot.status,
        )
        if self._has_work() and not self._snapshot.deferral_limit_reached:
            self._schedule(self.config.debounce_sec, "debounce")

    def _change_locked(self, **values) -> ScribeSnapshot | None:
        info = getattr(self.llm, "provider_info", None)
        if callable(info):
            values = {**info(), **values}
        data = self._snapshot.model_dump()
        data.update(values)
        data["pending_count"] = max(0, len(self._segments) - data["processed_count"])
        data["changed_fields"] = values.get("changed_fields", [])
        # A content diff is an event, not a reason to increment unchanged polls.
        comparison = {key: value for key, value in data.items() if key != "changed_fields"}
        old = self._snapshot.model_dump(exclude={"changed_fields"})
        if comparison == old:
            return None
        data["version"] += 1
        self._snapshot = ScribeSnapshot.model_validate(data)
        return self.snapshot

    async def _notify(self, snapshot: ScribeSnapshot | None):
        if snapshot is None or self.on_update is None:
            return
        async with self._notification_lock:
            try:
                await self.on_update(snapshot)
            except Exception:
                # Callback/provider exception strings can contain clinical data.
                logger.warning("live_scribe category=update_callback_failed")

    async def _transition(self, **values):
        async with self._update_lock:
            snapshot = self._change_locked(**values)
        await self._notify(snapshot)

    async def refresh_provider_status(self):
        if callable(getattr(self.llm, "provider_info", None)):
            await self._transition()

    def _cancel_timer(self):
        if self._timer is not None:
            self._timer.cancel()
        self._timer = None
        self._timer_reason = None

    def _schedule(self, delay: float, reason: str):
        if self._closed:
            return
        self._cancel_timer()

        async def wake():
            try:
                await self._sleep(max(0.0, delay))
                self._timer = None
                self._timer_reason = None
                self._start_worker()
            except asyncio.CancelledError:
                pass

        self._timer_reason = reason
        self._timer = asyncio.create_task(wake())

    def _has_work(self) -> bool:
        return (
            self.pending_count > 0 or self._job is not None
            or self._refresh_epoch != self._processed_refresh_epoch
            or (self._snapshot.finalize_requested and not self._snapshot.final)
        )

    def _start_worker(self):
        if not self._closed and (self._worker is None or self._worker.done()) and self._has_work():
            self._worker = asyncio.create_task(self._drain())

    async def push_segment(self, segment: TranscriptSegment):
        if self._closed:
            raise RuntimeError("The scribe engine is closed")
        segment = TranscriptSegment.model_validate(segment).model_copy(deep=True)
        if segment.id in self._seen:
            return
        self._seen.add(segment.id)
        self._segments.append(segment)
        await self._transition(final=False if self._snapshot.final else self._snapshot.final)
        if self._snapshot.deferral_limit_reached:
            return
        if self._worker is not None and not self._worker.done():
            return
        # New input joins a deferred batch without bringing its deadline forward.
        if self._timer_reason not in {"quota", "provider", "interval"}:
            self._schedule(self.config.debounce_sec, "debounce")

    async def apply_doctor_edit(self, field: str, value: str, *, expected_version: int | None = None):
        if self._closed:
            raise RuntimeError("The scribe engine is closed")
        if field not in FIELD_NAMES or not isinstance(value, str):
            raise ValueError("Invalid live scribe field edit")
        async with self._update_lock:
            if expected_version is not None and self._snapshot.version != expected_version:
                raise ScribeVersionConflict("stale_version")
            before = self._snapshot.draft
            data = before.model_dump()
            data[field] = [DraftItem(text=value, source_segment_ids=[], origin="doctor_edit")] if value.strip() else []
            candidate = ClinicalDraft.model_validate(data)
            revisions = dict(self._snapshot.field_revisions)
            revisions[field] = revisions.get(field, 0) + 1
            locks = sorted(set(self._snapshot.locked_fields) | {field})
            snapshot = self._change_locked(
                draft=candidate.model_dump(), locked_fields=locks,
                field_revisions=revisions, changed_fields=changed_fields(before, candidate),
            )
        await self._notify(snapshot)

    async def unlock_field(self, field: str, *, expected_version: int | None = None):
        if self._closed:
            raise RuntimeError("The scribe engine is closed")
        if field not in FIELD_NAMES:
            raise ValueError("Invalid live scribe field")
        async with self._update_lock:
            if expected_version is not None and self._snapshot.version != expected_version:
                raise ScribeVersionConflict("stale_version")
            if field not in self._snapshot.locked_fields:
                return
            revisions = dict(self._snapshot.field_revisions)
            revisions[field] = revisions.get(field, 0) + 1
            snapshot = self._change_locked(
                locked_fields=[name for name in self._snapshot.locked_fields if name != field],
                field_revisions=revisions, final=False,
            )
            self._refresh_epoch += 1
        await self._notify(snapshot)
        if not self._snapshot.deferral_limit_reached and self._timer_reason not in {"quota", "provider", "interval"}:
            self._schedule(self.config.debounce_sec, "debounce")

    def _context(self, end: int, finalizing: bool) -> list[TranscriptSegment]:
        if finalizing:
            return self._segments[:end]
        start = self._snapshot.processed_count
        required = {
            source for field in FIELD_NAMES for item in getattr(self._snapshot.draft, field)
            for source in item.source_segment_ids
        }
        first = max(0, start - self.config.context_segments)
        return [segment for index, segment in enumerate(self._segments[:end])
                if index >= first or segment.id in required]

    def _backoff_delay(self, failures: int) -> float:
        cap = getattr(self.llm, "backoff_max_sec", self.config.backoff_max_sec)
        power = min(failures - 1, 30)
        base = min(cap, self.config.backoff_base_sec * 2 ** power)
        return min(cap,
                   base * (1 + self.config.backoff_jitter_ratio * self._jitter()))

    def _deferral_limit(self, count: int) -> tuple[str | None, float]:
        elapsed = max(0.0, self._clock() - self._deferred_since) if self._deferred_since is not None else 0.0
        reason = ("count" if count >= self.config.max_consecutive_deferrals else
                  "duration" if elapsed >= self.config.max_deferral_minutes * 60 else None)
        return reason, elapsed

    async def resume_deferred(self):
        """Explicit caller action only; provider/RPM cooldowns are never cleared."""
        self._deferred_since = None
        await self._transition(consecutive_deferrals=0, deferral_started_at=None,
                               deferral_elapsed_sec=0.0, deferral_limit_reached=False,
                               deferral_limit_reason=None)

    async def request_resume(self, *, expected_version: int):
        """Explicit versioned recovery; never erase shared cooldowns/budgets.

        A capped worker can still be publishing its last persistence callback.
        Let it retire before changing its ceiling or scheduling a replacement.
        There is no in-flight provider request while that ceiling is set.
        """
        if self._closed:
            raise RuntimeError("The scribe engine is closed")
        if self._snapshot.deferral_limit_reached and self._worker is not None:
            await asyncio.shield(self._worker)
        async with self._update_lock:
            if self._snapshot.version != expected_version:
                raise ScribeVersionConflict("stale_version")
            if not self._snapshot.deferral_limit_reached or self._snapshot.final:
                raise ScribeResumeUnavailable("resume_not_available")
            admission = self.limiter.peek(self.llm.limiter_key)
            interval = (max(0.0, self.config.min_interval_sec - (self._clock() - self._last_started))
                        if self._last_started is not None else 0.0)
            delay = max(admission.delay, interval)
            reason = admission.reason if admission.delay > 0 else "interval"
            self._deferred_since = None
            snapshot = self._change_locked(
                consecutive_deferrals=0, deferral_started_at=None, deferral_elapsed_sec=0.0,
                deferral_limit_reached=False, deferral_limit_reason=None,
                status="waiting_provider" if reason == "provider" else "waiting_quota" if reason == "quota" else "listening",
                error_code="provider_unavailable" if reason == "provider" else None,
                retry_after_sec=delay if delay > 0 else None,
            )
        await self._notify(snapshot)
        if self._has_work():
            self._schedule(delay, reason if delay > 0 else "debounce")

    async def _defer(self, delay: float, *, quota: bool = False, provider: bool = False):
        values = {}
        if quota or provider:
            if self._deferred_since is None:
                self._deferred_since = self._clock()
            count = self._snapshot.consecutive_deferrals + 1
            reason, elapsed = self._deferral_limit(count)
            values = dict(consecutive_deferrals=count, deferral_elapsed_sec=elapsed,
                          deferral_started_at=self._snapshot.deferral_started_at or datetime.now(timezone.utc),
                          deferral_limit_reached=reason is not None, deferral_limit_reason=reason)
        await self._transition(
            status="waiting_provider" if provider else "waiting_quota" if quota else "listening",
            retry_after_sec=max(0.0, delay), error_code="provider_unavailable" if provider else None,
            **values,
        )
        if self._snapshot.deferral_limit_reached:
            self._cancel_timer()
            return
        if self._deferred_since is not None:
            delay = min(delay, max(0.0, self.config.max_deferral_minutes * 60 -
                                   (self._clock() - self._deferred_since)))
        self._schedule(delay, "provider" if provider else "quota" if quota else "interval")

    async def _fail(self, code: str):
        self._job = None
        await self._transition(status="error", error_code=code, retry_after_sec=None, final=False)
        logger.warning("live_scribe category=%s", code)

    async def _run_job(self) -> bool:
        while not self._closed:
            reason, elapsed = self._deferral_limit(self._snapshot.consecutive_deferrals)
            if self._snapshot.deferral_limit_reached or reason:
                await self._transition(deferral_limit_reached=True,
                                       deferral_limit_reason=reason or self._snapshot.deferral_limit_reason,
                                       deferral_elapsed_sec=elapsed)
                self._cancel_timer()
                return False
            now = self._clock()
            routing = callable(getattr(self.llm, "select_provider", None))
            if self._last_started is not None and (not routing or self._last_provider_key == self.llm.limiter_key):
                delay = self.config.min_interval_sec - (now - self._last_started)
                if delay > 0:
                    provider_delay = self.limiter.provider_delay(self.llm.limiter_key)
                    await self._defer(provider_delay or delay, provider=provider_delay > 0)
                    return False
            finalizing = self._snapshot.finalize_requested and not self._snapshot.final
            batch_size = getattr(self.llm, "batch_size", None)
            end = (min(len(self._segments), self._snapshot.processed_count + batch_size)
                   if batch_size and not finalizing else len(self._segments))
            self._last_attempt_end = end
            before = self.snapshot
            refresh_epoch = self._refresh_epoch
            aliases = make_aliases(self._context(end, finalizing))
            prompt = build_user_prompt(before.draft, aliases, before.locked_fields, finalizing)
            if self._job.failures:
                prompt += "\nRepair the previous invalid response. Return only the complete JSON schema."
            if len(prompt) + len(SYSTEM_PROMPT) > self.config.max_input_chars:
                await self._fail("input_too_large")
                return False
            # Observers may persist state slowly. Reserve only AFTER that await,
            # immediately before HTTP, so a reservation cannot expire beforehand.
            await self._transition(status="thinking", error_code=None, retry_after_sec=None)
            attempt = self.llm.select_provider() if routing else self.llm
            attempt_key = attempt.limiter_key
            admission = self.limiter.acquire(attempt_key)
            if admission.delay > 0:
                await self._defer(admission.delay, quota=admission.reason == "quota",
                                  provider=admission.reason == "provider")
                return False
            self._last_started = self._clock()
            self._last_provider_key = attempt_key
            try:
                async with asyncio.timeout(self.config.request_timeout_sec):
                    raw = await attempt.complete_json(SYSTEM_PROMPT, prompt, response_schema())
                if not isinstance(raw, str) or len(raw) > self.config.max_output_chars:
                    raise ValueError("Invalid provider output size")
                update = parse_update(raw).update
            except QuotaDeferred as exc:
                self._quota_failures += 1
                if exc.delay_seconds is not None and exc.delay_seconds > 0:
                    delay = exc.delay_seconds
                else:
                    delay = self._backoff_delay(self._quota_failures)
                # A zero/expired header must not create a tight retry loop.
                self.limiter.defer(attempt_key, delay)
                await self._defer(delay, quota=True)
                return False
            except ProviderUnavailable as exc:
                self._provider_failures += 1
                delay = self._backoff_delay(self._provider_failures)
                if exc.delay_seconds is not None and exc.delay_seconds > delay:
                    delay = exc.delay_seconds
                self.limiter.defer(attempt_key, delay, reason="provider")
                if routing and self.llm.limiter_key != attempt_key:
                    delay = 0.0
                await self._defer(delay, provider=True)
                return False
            except (ValidationError, ValueError, TimeoutError, ProviderError) as exc:
                # Only opted-in adapters defer the engine's total request deadline;
                # Gemini/Ollama keep their existing ordinary retry/error behavior.
                if isinstance(exc, TimeoutError) and getattr(self.llm, "defer_timeouts", False):
                    if callable(getattr(attempt, "record_deadline", None)):
                        attempt.record_deadline()
                    self._provider_failures += 1
                    delay = self._backoff_delay(self._provider_failures)
                    self.limiter.defer(attempt_key, delay, reason="provider")
                    if routing and self.llm.limiter_key != attempt_key:
                        delay = 0.0
                    await self._defer(delay, provider=True)
                    return False
                if self._snapshot.consecutive_deferrals:
                    await self.resume_deferred()
                self._job.failures += 1
                retryable = not isinstance(exc, ProviderError) or exc.retryable
                if not retryable or self._job.failures > self.config.max_retries:
                    await self._fail(exc.code if isinstance(exc, ProviderError) else (
                        "request_timeout" if isinstance(exc, TimeoutError) else "invalid_output"))
                    return False
                continue
            except Exception:
                await self._fail("provider_failed")
                return False

            self._quota_failures = 0
            self._provider_failures = 0
            self._deferred_since = None
            candidate = ground_update(update.fields, aliases, before.draft, before.locked_fields)
            questions_only = bool(aliases) and all(
                segment.speaker == "doctor" and is_doctor_question(segment.text)
                for segment in aliases.values()
            )
            async with self._update_lock:
                current = self._snapshot
                data = candidate.model_dump()
                # Locks/revisions are read AFTER inference, including edit+unlock.
                for field in FIELD_NAMES:
                    if (field in current.locked_fields or
                            current.field_revisions.get(field, 0) != before.field_revisions.get(field, 0)):
                        data[field] = getattr(current.draft, field)
                candidate = ClinicalDraft.model_validate(data)
                questions = current.suggested_questions if questions_only else filter_suggestions(
                    update.suggested_questions, self._segments, current.suggested_questions,
                )
                final = finalizing and end == len(self._segments) and refresh_epoch == self._refresh_epoch
                snapshot = self._change_locked(
                    draft=candidate.model_dump(), changed_fields=changed_fields(current.draft, candidate),
                    suggested_questions=questions, processed_count=end, final=final,
                    status="listening", error_code=None, retry_after_sec=None,
                    consecutive_deferrals=0, deferral_started_at=None, deferral_elapsed_sec=0.0,
                    deferral_limit_reached=False, deferral_limit_reason=None,
                )
                self._processed_refresh_epoch = refresh_epoch
            self._job = None
            await self._notify(snapshot)
            return True
        return False

    async def _drain(self):
        try:
            if self._route_changed_pending:
                self._route_changed_pending = False
                if self._snapshot.deferral_limit_reached:
                    await self.resume_deferred()
                await self.refresh_provider_status()
            while not self._closed and self._has_work():
                finalizing = self._snapshot.finalize_requested and not self._snapshot.final
                pending = self._segments[self._snapshot.processed_count:]
                questions_only = bool(pending) and all(
                    segment.speaker == "doctor" and is_doctor_question(segment.text)
                    for segment in pending
                )
                if not finalizing and self._job is None and pending and (questions_only or is_low_value_batch(pending)):
                    await self._transition(processed_count=len(self._segments))
                    continue
                if not self._segments:
                    self._processed_refresh_epoch = self._refresh_epoch
                    await self._transition(final=finalizing, status="listening", error_code=None)
                    break
                self._job = self._job or _Generation()
                if not await self._run_job():
                    break
        except asyncio.CancelledError:
            raise
        except Exception:
            # An observer/validation/programming failure must not leak input text.
            await self._fail("engine_failed")
        finally:
            self._worker = None
            if not self._closed and self._route_changed_pending and self._has_work():
                self._schedule(0.0, "route")
            # An arrival during the last failed attempt needs one new wakeup.
            # With no new input, leave failures dormant instead of retry-looping.
            if (not self._closed and self._snapshot.status == "error"
                    and len(self._segments) > self._last_attempt_end):
                self._schedule(self.config.debounce_sec, "debounce")

    async def flush(self) -> ScribeSnapshot:
        """Bypass debounce, never interval/quota/health cooldowns or their timers."""
        if self._closed:
            raise RuntimeError("The scribe engine is closed")
        self._cancel_timer()
        self._start_worker()
        if self._worker is not None:
            await asyncio.shield(self._worker)
        return self.snapshot

    async def finalize(self) -> ScribeSnapshot:
        """Caller must confirm room closure; one successful full pass per cursor."""
        if self._closed:
            raise RuntimeError("The scribe engine is closed")
        async with self._finalize_lock:
            if self._snapshot.final and not self.pending_count:
                return self.snapshot
            await self.request_finalize()
            return await self.flush()

    async def request_finalize(self) -> ScribeSnapshot:
        """Mark durable intent and schedule work without awaiting inference."""
        if self._closed:
            raise RuntimeError("The scribe engine is closed")
        if not self._snapshot.final or self.pending_count:
            await self._transition(finalize_requested=True, final=False)
            if not self._snapshot.deferral_limit_reached:
                self._start_worker()
        return self.snapshot

    async def aclose(self):
        """Cancel owned timers/work; do not finalize or close a shared provider."""
        self._closed = True
        if self._unsubscribe_provider is not None:
            self._unsubscribe_provider()
        self._cancel_timer()
        if self._worker is not None:
            task = self._worker
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
