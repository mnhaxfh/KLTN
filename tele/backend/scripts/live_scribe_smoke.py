r"""Replay a fabricated conversation through the real S1 provider and engine.

Run from tele/backend: venv\Scripts\python.exe scripts/live_scribe_smoke.py
Only the smoke entry point imports this script. No database/app settings,
ingest, video, frontend, model download, or additional dependency is involved.
"""

import argparse
import asyncio
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
import hashlib
import json
import logging
import math
import os
from pathlib import Path
import statistics
import sys
import time
from types import SimpleNamespace
from uuid import NAMESPACE_URL, uuid5

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from dotenv import dotenv_values
import httpx
from pydantic import TypeAdapter, ValidationError

from app.services.live_scribe.config import ScribeConfig
from app.services.live_scribe.engine import ScribeEngine
from app.services.live_scribe.factory import create_provider, create_fallback_provider
from app.services.live_scribe.grounding import evaluate_update
from app.services.live_scribe.llm.base import ProviderError, ProviderUnavailable, QuotaDeferred
from app.services.live_scribe.prompts import PROMPT_VERSION, SYSTEM_PROMPT
from app.services.live_scribe.rate_limiter import get_process_limiter
from app.services.live_scribe.schema import ClinicalDraft, DraftItem, FIELD_NAMES, TranscriptSegment, WireUpdate, response_schema
from app.services.live_scribe.suggestions import is_doctor_question
from app.services.live_scribe.validation import parse_update
from scripts.live_scribe_diagnostics import ResponseCapture, diagnose, diagnosis_totals
from scripts.live_scribe_evaluation import audit_operations, evaluate_checklist, no_op_counts
from scripts.live_scribe_costs import token_costs

REASONS = ("unknown_alias", "wrong_speaker_role", "question_source", "schema_error", "duplicate_item", "unknown_item", "locked_field")
DEFAULT_FIXTURE = Path(__file__).parent / "fixtures" / "live_scribe_dental_fake.json"
SECOND_FIXTURE = Path(__file__).parent / "fixtures" / "live_scribe_post_extraction_fake.json"


def config_name(name):
    return "SCRIBE_" + {"provider": "LLM_PROVIDER", "rpm_budget": "LLM_RPM_BUDGET"}.get(name, name.upper())


def load_settings(env_file, *, provider=None):
    """Read existing dotenv/env configuration without importing global Settings."""
    values = dict(dotenv_values(env_file)) if env_file.is_file() else {}
    values.update(os.environ)
    if provider and provider != "fallback":
        values["SCRIBE_LLM_PROVIDER"] = provider
    config = ScribeConfig(**{
        name: values[config_name(name)] for name in ScribeConfig.model_fields
        if values.get(config_name(name)) not in (None, "")
    })
    settings = {config_name(name): value for name, value in config.model_dump().items()}
    settings.update(
        LIVE_SCRIBE_ENABLED=True,  # This executable is independent of app rollout.
        LLAMA_API_URL=values.get("LLAMA_API_URL") or "http://localhost:11434/api/chat",
        LLAMA_DEFAULT_MODEL=values.get("LLAMA_DEFAULT_MODEL") or "",
        LLAMA_EXTRACTION_THINK=TypeAdapter(bool).validate_python(values.get("LLAMA_EXTRACTION_THINK") or False),
        SCRIBE_GEMINI_API_KEY=values.get("SCRIBE_GEMINI_API_KEY") or "",
        SCRIBE_GEMINI_MODEL=values.get("SCRIBE_GEMINI_MODEL") or "",
    )
    settings.update(
        LLM_FALLBACK_ENABLED=TypeAdapter(bool).validate_python(values.get("LLM_FALLBACK_ENABLED") or False),
        **{key: values.get(key) or default for key, default in {
            "LLM_FALLBACK_PROVIDER": "", "FALLBACK_BASE_URL": "", "FALLBACK_API_KEY": "",
            "FALLBACK_MODEL": "", "FALLBACK_RESPONSE_FORMAT": "auto", "FALLBACK_REASONING_EFFORT": "low",
        }.items()},
    )
    price_prefix = "FALLBACK" if provider == "fallback" else "SCRIBE"
    settings["PRICING"] = {
        "input_usd_per_million": values.get(price_prefix + "_INPUT_PRICE_USD_PER_MILLION"),
        "output_usd_per_million": values.get(price_prefix + "_OUTPUT_PRICE_USD_PER_MILLION"),
        "cached_input_usd_per_million": values.get(price_prefix + "_CACHED_INPUT_PRICE_USD_PER_MILLION"),
        "usd_to_vnd": values.get("LLM_COST_USD_TO_VND"),
    }
    if config.provider == "ollama" and not settings["LLAMA_DEFAULT_MODEL"]:
        raise ValueError("Set LLAMA_DEFAULT_MODEL for the smoke provider")
    return config, SimpleNamespace(**settings)


def load_fixture(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    turns = data.get("turns", [])
    if data.get("fake_data") is not True or not 30 <= len(turns) <= 40:
        raise ValueError("Fixture must declare fake_data=true and contain 30 to 40 turns")
    question_indexes = [index for index, turn in enumerate(turns) if turn.get("phase") == "doctor_questions"]
    if not question_indexes or question_indexes != list(range(question_indexes[0], question_indexes[-1] + 1)):
        raise ValueError("Fixture needs one contiguous doctor_questions phase")
    if question_indexes[0] == 0 or question_indexes[-1] == len(turns) - 1:
        raise ValueError("Question phase must have conversation before and after it")
    segments = []
    for index, turn in enumerate(turns):
        item = TranscriptSegment(
            id=uuid5(NAMESPACE_URL, f"live-scribe-smoke/{data['fixture_id']}/{index}"),
            speaker=turn["speaker"], text=turn["text"],
            start_ts=float(index * 3), end_ts=float(index * 3 + 2),
        )
        if index in question_indexes and (item.speaker != "doctor" or not is_doctor_question(item.text)):
            raise ValueError("Question phase must contain only recognized doctor questions")
        segments.append(item)
    return data, segments, question_indexes


def batches(segments, question_indexes, batch_size):
    first, end = question_indexes[0], question_indexes[-1] + 1
    for start in range(0, first, batch_size):
        yield "conversation", segments[start:min(start + batch_size, first)]
    # No prior/following patient turn can be merged into this phase by batching.
    yield "doctor_questions", segments[first:end]
    for start in range(end, len(segments), batch_size):
        yield "conversation", segments[start:start + batch_size]


def empty_rejections():
    return {reason: [] for reason in REASONS}


def candidate_items(raw):
    """Recover item counts from an invalid envelope without inventing items."""
    try:
        body = json.loads(raw)
    except (ValueError, TypeError):
        return []
    fields = body.get("fields", body) if isinstance(body, dict) else None
    if not isinstance(fields, dict):
        return []
    return [{"field": name, "text": item.get("text") if isinstance(item, dict) else None}
            for name in FIELD_NAMES if isinstance(fields.get(name), list)
            for item in fields[name]]


@dataclass
class Attempt:
    number: int
    mode: str
    status: str = "started"
    latency_ms: float = 0.0
    accepted_counts: dict = field(default_factory=lambda: {name: 0 for name in FIELD_NAMES})
    rejected: dict = field(default_factory=empty_rejections)
    schema_error: bool = False
    schema_item_count_unknown: bool = False
    schema_rejected_item_count: int = 0
    error_code: str | None = None
    diagnostic: dict | None = None
    http_error: dict | None = None
    accepted_operations: list = field(default_factory=list)
    applied_operations: list = field(default_factory=list)
    expected_draft_text: dict | None = None
    operations_verified_against_snapshot: bool = False
    batch: str = "initial"
    transient_category: str | None = None
    harness_cancelled: bool = False
    usage_counts: dict = field(default_factory=dict)


class MeteredProvider:
    """Observe real attempts; never modify model responses or retry outside S1."""

    def __init__(self, inner, config, *, capture_raw=False, capture=None, redact=(), stop_on_failure=False,
                 tolerate_failures=0):
        self.inner, self.config = inner, config
        self.model, self.limiter_key = inner.model, inner.limiter_key
        self.attempts = []
        self.capture_raw, self.capture, self.redact = capture_raw, capture, redact
        self.stop_on_failure = stop_on_failure
        self.tolerate_failures = tolerate_failures
        self.batch_name = "initial"
        self.harness_stopping = False

    @property
    def failed_attempt(self):
        return next((attempt for attempt in self.attempts if attempt.schema_error or
                     attempt.status not in {"valid_response", "usable_partial"}), None)

    @property
    def blocking_failure(self):
        """Admit only core-owned recovery; never initiate an adapter call here."""
        transients = 0
        for attempt in self.attempts:
            if attempt.harness_cancelled:
                continue
            if attempt.transient_category:
                transients += 1
                if transients <= self.tolerate_failures:
                    continue
            if attempt.schema_error or attempt.status not in {"valid_response", "usable_partial"}:
                return attempt
        return None

    async def complete_json(self, system, user, json_schema):
        if self.stop_on_failure and self.blocking_failure is not None:
            # Evaluation-only gate: even a core retry cannot send another HTTP
            # request after failure. Do not consume a fabricated attempt count.
            raise ProviderError("smoke_stopped_after_request_failure")
        # Repair suffix is deliberately outside the input JSON in the S1 core.
        prompt, _ = json.JSONDecoder().raw_decode(user)
        record = Attempt(len(self.attempts) + 1, prompt["mode"], batch=self.batch_name)
        started = time.perf_counter()
        if self.capture:
            self.capture.raw, self.capture.length_limited = "", False
            self.capture.http_error = None
            self.capture.usage = {}
        try:
            try:
                raw = await self.inner.complete_json(system, user, json_schema)
            finally:
                # Exclude diagnostic parsing/auditing as well as engine waits.
                record.latency_ms = (time.perf_counter() - started) * 1000
            try:
                if not isinstance(raw, str) or len(raw) > self.config.max_output_chars:
                    raise ValueError("Invalid output size")
                parsed = parse_update(raw)
            except (ValidationError, ValueError) as exc:
                recovered = candidate_items(raw)
                record.status, record.schema_error = "schema_error", True
                record.schema_item_count_unknown = not recovered
                record.schema_rejected_item_count = len(recovered)
                record.rejected["schema_error"] = recovered or [{
                    "field": None, "text": None, "item_count_unknown": True,
                }]
                if not isinstance(exc, ValidationError):
                    try:
                        WireUpdate.model_validate_json(raw)
                    except ValidationError as strict_error:
                        exc = strict_error
                record.diagnostic = diagnose(raw, exc, capture_raw=self.capture_raw, redact=self.redact)
            else:
                # Guard eligibility depends on aliases/speaker/text, not UUIDs.
                # Diagnostic-only UUIDs never replace engine inputs/evidence.
                aliases = {entry["alias"]: TranscriptSegment(
                    id=uuid5(NAMESPACE_URL, "smoke-audit/" + entry["alias"]),
                    speaker=entry["speaker"], text=entry["text"], start_ts=0.0, end_ts=0.0,
                ) for entry in prompt["segments"]}
                current = ClinicalDraft(**{name: [DraftItem(
                    text=item["text"], origin=item["origin"],
                    source_segment_ids=[aliases[alias].id for alias in item["sources"]],
                ) for item in prompt.get("current_draft", {}).get(name, [])] for name in FIELD_NAMES})
                evaluated = evaluate_update(parsed.update.fields, aliases, current, prompt.get("locked_fields", []))
                record.accepted_operations = audit_operations(parsed.update.fields, aliases, current, prompt.get("locked_fields", []))
                record.expected_draft_text = {name: [item.text for item in getattr(evaluated.draft, name)] for name in FIELD_NAMES}
                record.accepted_counts = {name: len(evaluated.accepted[name]) for name in FIELD_NAMES}
                for rejected in evaluated.rejected:
                    record.rejected[rejected.reason].append(asdict(rejected))
                record.status = "usable_partial" if parsed.issues else "valid_response"
                if parsed.issues:
                    record.schema_error = True
                    record.schema_rejected_item_count = len(parsed.rejected_items)
                    record.rejected["schema_error"] = parsed.rejected_items
                    record.diagnostic = diagnose(raw, issues=parsed.issues, salvaged=True,
                                                  capture_raw=self.capture_raw, redact=self.redact)
            return raw  # The real engine performs its own unchanged validation.
        except QuotaDeferred:
            record.status, record.error_code = "http_429", "provider_quota"
            record.http_error = self.capture.http_error if self.capture else None
            raise
        except ProviderUnavailable as exc:
            record.status, record.error_code = "provider_unavailable", "provider_unavailable"
            record.http_error = self.capture.http_error if self.capture else None
            status = record.http_error["http_status"] if record.http_error else exc.http_status
            if status == 429:
                record.status, record.error_code = "http_429", "provider_quota"
            else:
                record.transient_category = ("timeout" if exc.reason == "provider_timeout" else
                                             "503" if status == 503 else "other")
            raise
        except ProviderError as exc:
            record.status, record.error_code = "provider_error", exc.code
            record.http_error = self.capture.http_error if self.capture else None
            if exc.code in {"provider_timeout", "request_timeout", "request_cancelled"}:
                record.transient_category = "other" if exc.code == "request_cancelled" else "timeout"
            if exc.code in {"provider_incomplete", "provider_empty_response", "provider_invalid_envelope"}:
                record.schema_error = True
                record.diagnostic = diagnose(
                    self.capture.raw if self.capture else "", provider_code=exc.code,
                    length_limited=self.capture.length_limited if self.capture else False,
                    capture_raw=self.capture_raw, redact=self.redact,
                )
            raise
        except TimeoutError:
            record.status, record.error_code = "timeout", "request_timeout"
            record.transient_category = "timeout"
            raise
        except asyncio.CancelledError:
            record.status, record.error_code = "cancelled", "request_cancelled"
            record.harness_cancelled = self.harness_stopping
            # asyncio.timeout cancels the adapter inside the unchanged engine.
            # Early independent cancellation is recorded as other, not timeout.
            if not record.harness_cancelled:
                record.transient_category = ("timeout" if time.perf_counter() - started >=
                                             self.config.request_timeout_sec else "other")
            raise
        finally:
            record.usage_counts = dict(self.capture.usage) if self.capture else {}
            self.attempts.append(record)

    async def aclose(self):
        await self.inner.aclose()

    @property
    def defer_timeouts(self):
        return getattr(self.inner, "defer_timeouts", False)


class MeteredLimiter:
    def __init__(self, inner):
        self.inner = inner
        self.admission_deferrals = 0
        self.provider_admission_deferrals = 0
        self.provider_cooldown_events = 0
        self.quota_cooldown_events = 0

    def try_acquire(self, key):
        return self.acquire(key).delay

    def acquire(self, key):
        admission = self.inner.acquire(key)
        self.admission_deferrals += int(admission.delay > 0 and admission.reason == "quota")
        self.provider_admission_deferrals += int(admission.delay > 0 and admission.reason == "provider")
        return admission

    def provider_delay(self, key):
        delay = self.inner.provider_delay(key)
        self.provider_admission_deferrals += int(delay > 0)
        return delay

    def defer(self, key, delay, *, reason="quota"):
        self.provider_cooldown_events += int(reason == "provider")
        self.quota_cooldown_events += int(reason == "quota")
        self.inner.defer(key, delay, reason=reason)


def latency_summary(values):
    if not values:
        return {"samples": 0, "median_ms": None, "p95_ms": None}
    ordered = sorted(values)
    return {"samples": len(values), "median_ms": round(statistics.median(ordered), 3),
            "p95_ms": round(ordered[math.ceil(0.95 * len(ordered)) - 1], 3)}


def token_summary(attempts, key):
    values = sorted(attempt.usage_counts[key] for attempt in attempts if key in attempt.usage_counts)
    return {"samples": len(values), "median_tokens": statistics.median(values) if values else None,
            "p95_tokens": values[math.ceil(0.95 * len(values)) - 1] if values else None}


class QuotaSkip(Exception):
    """Evaluation may stop on exhausted external quota without altering the core."""


class EvaluationFailure(Exception):
    """Stop the standalone comparison after its first failed request."""

    def __init__(self, code="first_request_failure_stop"):
        self.code = code
        super().__init__(code)


class SmokeRun:
    def __init__(self, provider, limiter, *, stop_on_quota=False, stop_on_failure=False, clock=time.perf_counter):
        self.provider, self.limiter = provider, limiter
        self.updates = []
        self.batch_latencies = []
        self.batch_started = time.perf_counter()
        self.batch_name = "initial"
        self.batch_names = []
        self.attempt_cursor = 0
        self.interval_deferrals = 0
        self.updated = asyncio.Event()
        self.stop_on_quota = stop_on_quota
        self.stop_on_failure = stop_on_failure
        self.clock = clock
        self.wait_started = None
        self.wait_seconds = 0.0

    def waiting_seconds(self):
        return self.wait_seconds + (self.clock() - self.wait_started if self.wait_started is not None else 0)

    def finish_wait(self):
        self.wait_seconds = self.waiting_seconds()
        self.wait_started = None

    def observe_wait(self, snapshot):
        waiting = snapshot.status in {"waiting_provider", "waiting_quota"} or (
            snapshot.status == "listening" and snapshot.retry_after_sec is not None)
        if waiting and self.wait_started is None:
            self.wait_started = self.clock()
        elif not waiting and self.wait_started is not None:
            self.wait_seconds += max(0.0, self.clock() - self.wait_started)
            self.wait_started = None

    def check_failure(self):
        if self.stop_on_quota and any(attempt.status == "http_429" for attempt in self.provider.attempts):
            raise QuotaSkip
        failure = self.provider.blocking_failure
        if self.stop_on_failure and failure is not None:
            raise EvaluationFailure("transient_failure_limit_exceeded" if failure.transient_category and
                                    self.provider.tolerate_failures > 0 else "first_request_failure_stop")

    async def on_update(self, snapshot):
        self.observe_wait(snapshot)
        attempts = self.provider.attempts[self.attempt_cursor:]
        self.attempt_cursor = len(self.provider.attempts)
        rejected = empty_rejections()
        snapshot_text = {name: [item.text for item in getattr(snapshot.draft, name)] for name in FIELD_NAMES}
        for attempt in attempts:
            if snapshot.status == "listening" and attempt.expected_draft_text == snapshot_text:
                attempt.applied_operations = list(attempt.accepted_operations)
                attempt.operations_verified_against_snapshot = True
            for reason, items in attempt.rejected.items():
                rejected[reason].extend(items)
        if snapshot.status == "listening" and snapshot.retry_after_sec is not None:
            self.interval_deferrals += 1
        event = {
            "event": "update", "batch": self.batch_name,
            "version": snapshot.version, "status": snapshot.status,
            "latency_ms": round(sum(attempt.latency_ms for attempt in self.provider.attempts
                                    if attempt.batch == self.batch_name), 3),
            "provider_attempt_latencies_ms": [round(attempt.latency_ms, 3) for attempt in attempts],
            "accepted_items_by_field": {name: [item.text for item in getattr(snapshot.draft, name)] for name in FIELD_NAMES},
            "accepted_counts": {name: len(getattr(snapshot.draft, name)) for name in FIELD_NAMES},
            "rejected_items_since_previous_update": rejected,
            "processed_count": snapshot.processed_count, "final": snapshot.final,
            "schema_diagnostics_since_previous_update": [attempt.diagnostic for attempt in attempts if attempt.diagnostic],
            "applied_operations_since_previous_update": [operation for attempt in attempts for operation in attempt.applied_operations],
            "http_error_categories_since_previous_update": [attempt.http_error for attempt in attempts if attempt.http_error],
            "usage_counts_since_previous_update": [attempt.usage_counts for attempt in attempts],
            "no_op_operations_since_previous_update": [no_op_counts(attempt.applied_operations) for attempt in attempts],
            "error_code": snapshot.error_code, "retry_after_sec": snapshot.retry_after_sec,
        }
        self.updates.append(event)
        print(json.dumps(event, ensure_ascii=False), flush=True)
        self.updated.set()

    async def settle(self, engine, *, finalize=False):
        try:
            snapshot = await (engine.finalize() if finalize else engine.flush())
        except asyncio.CancelledError:
            if asyncio.current_task().cancelling():
                raise
            self.check_failure()
            raise EvaluationFailure("core_cancelled_no_retry") from None
        self.check_failure()
        while not (snapshot.final if finalize else engine.pending_count == 0):
            self.check_failure()
            if snapshot.deferral_limit_reached:
                raise EvaluationFailure("core_deferral_limit_reached")
            if self.provider.attempts and self.provider.attempts[-1].status == "cancelled" and snapshot.status == "thinking":
                # A bare CancelledError ends the core worker; do not fabricate a retry.
                raise EvaluationFailure("core_cancelled_no_retry")
            if snapshot.status == "error":
                if self.stop_on_failure:
                    raise EvaluationFailure("core_retry_exhausted")
                return snapshot
            self.updated.clear()
            # Timers are owned by the real engine. Never flush away their delay.
            try:
                await asyncio.wait_for(self.updated.wait(), timeout=0.25)
            except TimeoutError:
                pass
            snapshot = engine.snapshot
        self.check_failure()
        return snapshot

    def summarize(self, snapshot, *, stretch, error, metadata):
        rejected_counts = Counter({reason: 0 for reason in REASONS})
        accepted = 0
        for attempt in self.provider.attempts:
            accepted += sum(attempt.accepted_counts.values())
            for reason, items in attempt.rejected.items():
                rejected_counts[reason] += (attempt.schema_rejected_item_count if reason == "schema_error" else len(items))
        denominator = accepted + sum(rejected_counts.values())
        transient_counts = Counter(attempt.transient_category for attempt in self.provider.attempts
                                   if attempt.transient_category and not attempt.harness_cancelled)
        no_ops = []
        for batch in dict.fromkeys([*self.batch_names, *(attempt.batch for attempt in self.provider.attempts)]):
            counts = Counter({"identical_replace": 0, "identical_remove_add_pair": 0, "total": 0})
            for attempt in self.provider.attempts:
                if attempt.batch == batch:
                    counts.update(no_op_counts(attempt.applied_operations))
            no_ops.append({"batch": batch, **dict(counts)})
        return {
            "event": "summary", **metadata, "run_error": error,
            "completed": snapshot.final and error is None,
            "transient_failure_counts": {key: transient_counts[key] for key in ("503", "timeout", "other")},
            "transient_failures": sum(transient_counts.values()),
            "backoff_wait_seconds": round(self.waiting_seconds(), 6),
            "backoff_wait_definition": "Observed engine provider/quota/minimum-interval waiting states, measured once; excluded from latency statistics.",
            "no_op_operations_by_batch": no_ops,
            "no_op_operation_count": sum(item["total"] for item in no_ops),
            "no_op_definition": "Applied identical-text replacements and adjacent same-field remove/identical-add pairs within one response; a pair counts as one diagnostic no-op. Exact text equality; no extraction changes.",
            **diagnosis_totals(self.provider.attempts),
            "attempts_with_usable_output": sum(attempt.status in {"valid_response", "usable_partial"} for attempt in self.provider.attempts),
            "attempts_with_accepted_operations": sum(any(attempt.accepted_counts.values()) for attempt in self.provider.attempts),
            "usable_output_denominator": len(self.provider.attempts),
            "usable_output_definition": "Responses with at least one validated field list/item (including empty no-op lists) / all actual adapter attempts, including errors/timeouts/429 in the denominator. Source guards run after validation; usable does not mean clinically correct.",
            "guard_collateral_items_discarded": sum(
                item.get("collateral", False) for attempt in self.provider.attempts
                for items in attempt.rejected.values() for item in items),
            "http_attempts": len(self.provider.attempts),
            "schema_valid_responses": sum(attempt.status == "valid_response" for attempt in self.provider.attempts),
            "accepted_proposed_items": accepted, "rejected_proposed_items": sum(rejected_counts.values()),
            "acceptance_rate": round(accepted / denominator, 6) if denominator else None,
            "acceptance_denominator": denominator,
            "acceptance_definition": "Accepted proposed items / (accepted + rejected proposed items) across attempts; repeated snapshots are not recounted. Unknown item counts from unparseable schema-error responses are excluded.",
            "rejection_counts_by_reason": dict(rejected_counts),
            "schema_error_responses": sum(attempt.schema_error for attempt in self.provider.attempts),
            "schema_errors_with_unknown_item_count": sum(attempt.schema_item_count_unknown for attempt in self.provider.attempts),
            "provider_error_counts": dict(Counter(attempt.error_code for attempt in self.provider.attempts if attempt.error_code)),
            "http_error_categories": [attempt.http_error for attempt in self.provider.attempts if attempt.http_error],
            "first_failed_request": asdict(self.provider.failed_attempt) if self.provider.failed_attempt else None,
            "applied_operation_counts": {kind: sum(operation["operation"] == kind for attempt in self.provider.attempts
                                                  for operation in attempt.applied_operations) for kind in ("add", "replace", "remove")},
            "empty_fields": [name for name in FIELD_NAMES if not getattr(snapshot.draft, name)],
            "provider_attempt_latency": latency_summary([attempt.latency_ms for attempt in self.provider.attempts]),
            "completed_batch_latency": latency_summary(self.batch_latencies),
            "output_tokens": token_summary(self.provider.attempts, "candidatesTokenCount"),
            "thinking_tokens": token_summary(self.provider.attempts, "thoughtsTokenCount"),
            "usage_definition": "Only present nonnegative integer Gemini usageMetadata counts; missing values are unknown, not zero. Output=candidatesTokenCount; thinking=thoughtsTokenCount. No text retained in usage.",
            "latency_definition": "Provider latency measures actual adapter attempts including failures; completed-batch latency sums adapter attempt durations in each drained batch. Neither includes backoff/interval/quota waits. p95 uses nearest rank.",
            "http_429_count": sum(attempt.status == "http_429" for attempt in self.provider.attempts),
            "quota_admission_deferrals": self.limiter.admission_deferrals,
            "quota_cooldown_events": self.limiter.quota_cooldown_events,
            "provider_unavailable_count": sum(attempt.status == "provider_unavailable" for attempt in self.provider.attempts),
            "provider_admission_deferrals": self.limiter.provider_admission_deferrals,
            "provider_cooldown_events": self.limiter.provider_cooldown_events,
            "minimum_interval_deferrals": self.interval_deferrals,
            "doctor_question_stretch": stretch,
            "final": snapshot.final, "processed_count": snapshot.processed_count,
            "pending_count": snapshot.pending_count,
            "status": snapshot.status, "error_code": snapshot.error_code,
            "retry_after_sec": snapshot.retry_after_sec,
            "final_draft": snapshot.draft.model_dump(mode="json"),
            "clinical_quality_assessed": False,
        }


async def run(args, *, configured=None):
    config, settings = configured or load_settings(args.env_file, provider=getattr(args, "provider", None))
    timeout_override = getattr(args, "request_timeout_sec", None)
    if timeout_override is not None:
        # Run-local validated copies; neither defaults nor environment are mutated.
        config = ScribeConfig.model_validate({**config.model_dump(), "request_timeout_sec": timeout_override})
        settings = SimpleNamespace(**{**vars(settings), "SCRIBE_REQUEST_TIMEOUT_SEC": config.request_timeout_sec})
    tolerate_failures = getattr(args, "tolerate_failures", 0)
    max_runtime_sec = getattr(args, "max_runtime_sec", None)
    max_runtime_sec = max_runtime_sec if max_runtime_sec is not None else getattr(args, "max_run_minutes", 25) * 60
    fixture, segments, question_indexes = load_fixture(args.fixture)

    async def configured_url():
        return settings.LLAMA_API_URL

    # Use the S1 factory, while avoiding its lazy app-wide URL resolver import.
    capture_raw = bool(getattr(args, "capture_raw", False))
    capture = ResponseCapture(capture_raw=capture_raw)
    client = httpx.AsyncClient(timeout=config.request_timeout_sec, event_hooks={"response": [capture.response]})
    if getattr(args, "provider", None) == "fallback":
        raw_provider = create_fallback_provider(settings, client=client)
        if raw_provider is None:
            await client.aclose()
            raise ValueError("Fallback evaluation requires explicit opt-in")
    else:
        # Compare each provider in isolation; runtime failover must never mask a
        # failed Gemini evaluation or consume the other provider's quota.
        isolated = SimpleNamespace(**{**vars(settings), "LLM_FALLBACK_ENABLED": False})
        raw_provider = create_provider(isolated, client=client, url_resolver=configured_url)
    provider = MeteredProvider(raw_provider, config, capture_raw=capture_raw, capture=capture,
                               redact=(settings.SCRIBE_GEMINI_API_KEY, getattr(settings, "FALLBACK_API_KEY", "")), stop_on_failure=True,
                               tolerate_failures=tolerate_failures)
    limiter = MeteredLimiter(get_process_limiter(config.rpm_budget))
    observer = SmokeRun(provider, limiter, stop_on_quota=True, stop_on_failure=True)
    engine = ScribeEngine(provider, config=config, limiter=limiter, on_update=observer.on_update)
    metadata = {
        "provider": getattr(raw_provider, "provider", config.provider), "model": provider.model,
        "started_at_utc": datetime.now(timezone.utc).isoformat(),
        "fixture_id": fixture["fixture_id"], "turn_count": len(segments), "fake_data": True,
        "fixture_sha256": hashlib.sha256(args.fixture.read_bytes()).hexdigest(),
        "prompt_version": PROMPT_VERSION,
        "system_prompt_sha256": hashlib.sha256(SYSTEM_PROMPT.encode()).hexdigest(),
        "config": config.model_dump(), "batch_size": args.batch_size,
        "request_timeout_sec": config.request_timeout_sec,
        "tolerate_failures": tolerate_failures, "max_run_minutes": max_runtime_sec / 60,
        "capture_raw_enabled": capture_raw,
        "wire_schema_sha256": hashlib.sha256(json.dumps(response_schema(), sort_keys=True).encode()).hexdigest(),
        "grounding_sha256": hashlib.sha256((BACKEND_ROOT / "app/services/live_scribe/grounding.py").read_bytes()).hexdigest(),
        "validation_sha256": hashlib.sha256((BACKEND_ROOT / "app/services/live_scribe/validation.py").read_bytes()).hexdigest(),
        "engine_sha256": hashlib.sha256((BACKEND_ROOT / "app/services/live_scribe/engine.py").read_bytes()).hexdigest(),
        "schema_sha256": hashlib.sha256((BACKEND_ROOT / "app/services/live_scribe/schema.py").read_bytes()).hexdigest(),
    }
    print(json.dumps({"event": "start", **metadata}, ensure_ascii=False), flush=True)
    if config.provider == "gemini":
        print(json.dumps({"event": "external_provider_notice", "fake_data_only": True,
                          "transcripts_leave_system": True}), flush=True)
    stretch = None
    error = None
    try:
        async with asyncio.timeout(max_runtime_sec):
            for number, (phase, batch) in enumerate(batches(segments, question_indexes, args.batch_size), 1):
                if phase == "doctor_questions":
                    # Complete prior inference/deferred work before measuring.
                    await observer.settle(engine)
                    if engine.pending_count:
                        raise EvaluationFailure
                observer.batch_started = time.perf_counter()
                observer.batch_name = f"{number}:{phase}"
                observer.batch_names.append(observer.batch_name)
                provider.batch_name = observer.batch_name
                batch_attempt_start = len(provider.attempts)
                before = engine.state
                calls_before = len(provider.attempts)
                pending_before = engine.pending_count
                for item in batch:
                    await engine.push_segment(item)
                snapshot = await observer.settle(engine)
                if phase == "doctor_questions":
                    stretch = {
                        "turns": [question_indexes[0] + 1, question_indexes[-1] + 1],
                        "draft_changed": before != snapshot.draft,
                        "pending_before": pending_before, "pending_after": engine.pending_count,
                        "provider_attempts": len(provider.attempts) - calls_before,
                        "isolated": pending_before == 0,
                    }
                    print(json.dumps({"event": "doctor_question_stretch", **stretch}), flush=True)
                if engine.pending_count == 0:
                    observer.batch_latencies.append(sum(attempt.latency_ms for attempt in provider.attempts[batch_attempt_start:]))
            observer.batch_started = time.perf_counter()
            observer.batch_name = "finalize"
            observer.batch_names.append(observer.batch_name)
            provider.batch_name = observer.batch_name
            batch_attempt_start = len(provider.attempts)
            await observer.settle(engine, finalize=True)
            if engine.snapshot.final:
                observer.batch_latencies.append(sum(attempt.latency_ms for attempt in provider.attempts[batch_attempt_start:]))
    except TimeoutError:
        error = "run_deadline_exceeded"
    except QuotaSkip:
        error = "external_quota_exhausted_skip"
    except EvaluationFailure as exc:
        error = exc.code
    finally:
        observer.finish_wait()
        provider.harness_stopping = True
        await engine.aclose()
        await provider.aclose()
        await client.aclose()
    snapshot = engine.snapshot
    summary = observer.summarize(snapshot, stretch=stretch, error=error, metadata=metadata)
    summary["checklist"] = evaluate_checklist(snapshot.draft, fixture.get("expected_facts", {}))
    summary["token_costs"] = token_costs(provider.attempts, getattr(settings, "PRICING", {}))
    summary["score_eligible"] = summary["completed"] and not summary["transient_failure_counts"]["503"]
    print(json.dumps(summary, ensure_ascii=False), flush=True)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps({
            "summary": summary, "attempts": [asdict(attempt) for attempt in provider.attempts],
            "updates": observer.updates,
        }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return summary


async def compare(args):
    """One process/limiter for all rooms/models; never download a model."""
    from urllib.parse import urlsplit
    selected_provider = getattr(args, "provider", None)
    config, settings = load_settings(args.env_file, provider=selected_provider)
    installed = set()
    if selected_provider not in {"gemini", "fallback"}:
        parsed_url = urlsplit(settings.LLAMA_API_URL)
        tags_url = f"{parsed_url.scheme}://{parsed_url.netloc}/api/tags"
        async with httpx.AsyncClient(timeout=config.request_timeout_sec) as client:
            response = await client.get(tags_url)
            response.raise_for_status()
            installed = {item["name"] for item in response.json()["models"]}
    results = []
    gemini_exhausted = False
    failed = False
    stop_remaining = False
    selections = (("fallback", settings.FALLBACK_MODEL),) if selected_provider == "fallback" else (
        ("ollama", "qwen3.5:2b"), ("ollama", "qwen3.5:4b"), ("gemini", settings.SCRIBE_GEMINI_MODEL))
    for provider_name, model in selections:
        if selected_provider and selected_provider != provider_name:
            continue
        reason = None
        if provider_name == "ollama" and model not in installed:
            reason = "model_not_installed_no_pull"
        elif provider_name == "gemini" and not settings.SCRIBE_GEMINI_API_KEY:
            reason = "dedicated_key_missing"
        elif provider_name == "gemini" and not config.allow_external_llm:
            reason = "external_llm_not_allowed"
        elif provider_name == "gemini" and not model:
            reason = "gemini_model_missing"
        for fixture_path in (DEFAULT_FIXTURE, SECOND_FIXTURE):
            fixture, _, _ = load_fixture(fixture_path)
            skip = ("stopped_after_first_request_failure" if stop_remaining else None) or reason or ("external_quota_exhausted_skip" if provider_name == "gemini" and gemini_exhausted else None)
            if skip:
                results.append({"provider": provider_name, "model": model, "fixture_id": fixture["fixture_id"],
                                "skipped": skip, "http_attempts": 0})
                continue
            core_provider = config.provider if provider_name == "fallback" else provider_name
            run_config = config.model_copy(update={"provider": core_provider})
            run_settings = SimpleNamespace(**{**vars(settings), "SCRIBE_LLM_PROVIDER": core_provider})
            if provider_name == "ollama":
                run_settings.LLAMA_DEFAULT_MODEL = model
            run_args = argparse.Namespace(**{**vars(args), "fixture": fixture_path,
                "output": args.output_dir / f"{provider_name}-{model.replace(':', '-').replace('/', '-')}-{fixture_path.stem}.json"})
            summary = await run(run_args, configured=(run_config, run_settings))
            results.append(summary)
            gemini_exhausted = gemini_exhausted or (provider_name == "gemini" and summary["http_429_count"] > 0)
            incomplete = bool(summary["run_error"] or not summary["final"])
            failed = failed or incomplete
            # Tolerance is per fixture. The shared limiter's cooldown remains
            # intact across fixtures. A real 429 always stops the comparison.
            stop_remaining = summary["http_429_count"] > 0 or (incomplete and (
                not getattr(args, "tolerate_failures", 0) or summary["run_error"] not in {
                    "transient_failure_limit_exceeded", "run_deadline_exceeded", "core_retry_exhausted",
                    "core_cancelled_no_retry", "core_deferral_limit_reached",
                }))
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "comparison.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 1 if failed else 0


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file", type=Path, default=BACKEND_ROOT.parent / ".env")
    parser.add_argument("--fixture", type=Path, default=DEFAULT_FIXTURE)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--max-run-minutes", type=float, default=25, help="Per-fixture wall-clock limit, including waits (default: 25)")
    parser.add_argument("--max-runtime-sec", type=float, help="Legacy seconds override of --max-run-minutes")
    parser.add_argument("--tolerate-failures", type=int, default=0, help="Transient failures allowed per fixture; engine recovery only (default: 0)")
    parser.add_argument("--request-timeout-sec", type=float, help="Run-only per-request timeout override; leaves core defaults unchanged")
    parser.add_argument("--output", type=Path, help="Write fake-data JSON evidence in addition to stdout")
    parser.add_argument("--capture-raw", action="store_true", help="FAKE DATA ONLY: capture schema-error model text, at most 1500 characters per attempt")
    parser.add_argument("--compare", action="store_true", help="Evaluate both fixtures on installed 2B/4B and opted-in Gemini, sharing one process limiter")
    parser.add_argument("--provider", choices=("ollama", "gemini", "fallback"), help="Evaluate one provider in isolation; fallback uses FALLBACK_* env")
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).parent / "smoke-output")
    args = parser.parse_args(argv)
    for value in (args.max_run_minutes, args.max_runtime_sec, args.request_timeout_sec):
        if value is not None and (not math.isfinite(value) or value <= 0):
            parser.error("run limits and request timeout must be positive finite values")
    if args.batch_size < 1 or args.tolerate_failures < 0:
        parser.error("batch-size must be positive and tolerate-failures must be nonnegative")
    return args


def main():
    args = parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    try:
        if args.compare:
            return asyncio.run(compare(args))
        summary = asyncio.run(run(args))
        return 0 if summary["final"] and not summary["run_error"] else 1
    except (ValueError, ValidationError, ProviderError, OSError) as exc:
        # Never print configuration validation inputs or key-bearing exceptions.
        print(json.dumps({"event": "setup_error", "category": (
            exc.code if isinstance(exc, ProviderError) else type(exc).__name__)}), flush=True)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
