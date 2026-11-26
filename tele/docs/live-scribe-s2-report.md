# S2 — durable live drafts, post-commit handoff and doctor-only API

Date: 2026-10-22 (Asia/Saigon). Backend implementation completed; stopped before S3. No real LLM request, new dependency, frontend change, deployment migration, lease/fencing, database quota, or closure reconciler was introduced in this slice.

## Outcome and invariants

`LIVE_SCRIBE_ENABLED` remains false by default. A disabled backend returns `enabled=false` from the authenticated doctor capability endpoint and 404 from draft endpoints. It constructs no scribe manager/provider for ingest and makes no draft-table query. Existing transcript/summarize, diagnosis, medical-record, appointment-completion and webhook behavior remains unchanged.

The new ingest hook is in `TranscriptService.ingest_segment`, immediately after the existing `await transcript_repo.create(...)` returns. `TranscriptRepository.create` is unchanged: add, commit, refresh. The hook synchronously offers an appointment/room synchronization hint and returns the same saved segment; the route still returns `201 {"status":"ok"}`. It never awaits a scribe transaction, timer or provider. Scheduling/configuration errors are caught after commit and log only `live_scribe category=handoff_failed`; even an exception from the logging handler cannot fail the committed ingest.

The hint carries identifiers, so no request session, ORM entity or transcript text escapes into background work. This is a refinement of the plan's immutable segment handoff: the separate-session service queries all eligible persisted sources in the approved scope, including the just-committed segment and earlier missed notifications. Hints coalesce by room. Failed/dropped hints recover on the next segment or explicit finalize; this does not repair a base segment never successfully ingested.

The feature writes only `live_scribe_drafts`. It never calls diagnosis/save, creates a medical record, completes an appointment or enqueues a dentAI webhook. Only the existing doctor-save path does those things.

## Storage, recovery and lifecycle

One Alembic revision, **`p4f5a6b7c8d9`**, follows the actual pre-S2 head **`o3e4f5a6b7c8`** and adds exactly one table:

- Room primary key, appointment foreign key/index, immutable `session_started_at` boundary.
- Version, full JSON snapshot, locked fields, JSON processed-segment cursor, status, model, prompt version and final flag.
- Created/updated UTC timestamps and status/version checks.

No source-association or provider-limit table exists. Snapshot JSON includes field revisions, suggestions, changed fields, error/retry data, finalization intent and deferral-limit metadata. Status, locks and final/version columns are written atomically with the JSON content.

The boundary comes from the validated room log's `started_at`, falling back to its recorded `created_at`; no current-time boundary is invented. Recovery/finalize reads `transcript_segments` for the appointment with `created_at >= session_started_at`, ordered by creation time/ID, with **no upper bound or room column**. Later/overlapping sessions for the same appointment can therefore be mixed, and earlier segments are excluded. This is the approved lean-v1 scope, not exact room isolation.

The stored cursor retains processed IDs, not only a count/timestamp. On restart those IDs form the engine's processed prefix, followed by unprocessed eligible sources. A newly committed segment that sorts before prior rows is consequently still pending and cannot silently replace the processed prefix. The public cursor exposes count and last processed ID. Legacy unknown speaker labels, blank text or invalid numeric timestamps remain in the unchanged transcript store but are rejected as unusable core input with a safe category; they never become AI evidence.

`LiveScribeSessionManager` is keyed by exact room, owns coalesced handoff tasks and engines, and shares one configured provider. New-entry/recovery and persistence use short-lived sessions independent of request sessions; no transaction is held across inference. Versions and field revisions protect explicit edits, including edits during inference. Persistence coalesces to the latest full snapshot so an older notification cannot downgrade a newer durable state. Failed persistence is visible as `storage_error=persistence_unavailable`; a failed manual-edit write returns 503 rather than falsely acknowledging durable success. A subsequent operation retries storage.

Cache capacity is configured by `SCRIBE_MAX_SESSIONS` (default **128**). Only idle engines may be evicted, and their rows remain durable. Busy engines/queues are retained. If all slots are busy, new draft access can return 503 and handoff can fail safely; transcript ingest still commits, and later recovery remains possible. There is no TTL sweeper or closure reconciler.

Shutdown stops/coalesced handoffs, closes every engine and its timers/in-flight work, then closes the shared provider. Startup creates the manager only when enabled; the provider is lazy. V1 assumes **one backend process**. The provider/RPM limiter remains process-local and resets on process restart. Optimistic draft versions protect writes in the supported process; they do not coordinate worker ownership across replicas.

## Public API for S3

All paths have prefix `/api/v1`:

- `GET /calls/live-scribe/config`: existing JWT/account dependency plus doctor role; returns only `{enabled}`. This is the only frontend capability flag.
- `GET /calls/{appointment_id}/live-scribe?room_name=...&since_version=N`: full authorized snapshot, or `{version, unchanged:true}` when the version is unchanged. Unchanged is a small polling envelope; the client retains its last full snapshot.
- `PATCH /calls/{appointment_id}/live-scribe`: `{room_name, expected_version, operation:"edit", field, value}` or `{room_name, expected_version, operation:"unlock", field}`. Field names are the six-field whitelist; extra request keys are rejected. Edits append no diagnosis text and lock the live field, including an intentionally empty edit. A stale version returns 409.
- `POST /calls/{appointment_id}/live-scribe/finalize`: `{room_name}`, returning **202** and the current snapshot after persisting finalization intent, without awaiting inference. A room with neither `ended_at` nor revocation returns 409. A webhook receipt or browser disconnect alone does not satisfy closure.

A full GET carries the engine's `status`, including **`waiting_quota` and `waiting_provider`**, `error_code`, `retry_after_sec`, draft/evidence, locks, version, processed count/cursor, pending count, suggestions, changed fields, final/finalize state, session/model metadata and storage warning. Versions advance for observable pending/status/content/lock/finalization changes. No status is synthesized from a provider response in the API.

Every draft request rechecks current appointment responsibility, doctor role/active account, exact appointment/room membership, unique room-log match, and the room's recorded doctor when nonnull. Reassigned and unrelated doctors, patients, receptionists and admins are denied even if an engine is cached. Existing JWT security-version and linked dentAI account checks are retained. There is no draft relationship added to appointment/patient response models.

New API storage/validation exceptions are reduced to a safe 503 category rather than allowing the generic request logger to print draft-bearing exception values. Existing HTTP authorization/validation errors retain their expected status codes.

## Visible deferral ceiling

New backend settings:

```dotenv
SCRIBE_MAX_CONSECUTIVE_DEFERRALS=12
SCRIBE_MAX_DEFERRAL_MINUTES=10
SCRIBE_MAX_SESSIONS=128
```

At either deferral threshold, the engine stops scheduling automatic attempts and retains **`waiting_provider` or `waiting_quota`**, previous content, finalization intent and all queued eligible segments. Ingest and handoff continue accepting persisted transcript. Snapshot fields expose:

- `consecutive_deferrals`;
- `deferral_started_at` and `deferral_elapsed_sec`;
- `deferral_limit_reached` and `deferral_limit_reason` (`count` or `duration`);
- `pending_count` and the existing error/retry metadata.

Minimum-interval waits do not count toward the deferral count. The duration wakeup is bounded by the configured ceiling even when a provider supplies a much longer retry delay, so the condition appears without new input or polling. The ceiling survives draft reload. Edits/unlock do not silently resume capped inference. An explicit finalize request for a confirmed-closed room can reset the deferral episode, while respecting shared provider/RPM cooldowns. **There is no active-call retry endpoint in S2.** A doctor may therefore see a capped wait through the rest of an active call; S3 should display that state accurately.

Ordinary failures retain the existing single retry cap. No prompt, dental extraction logic, role/question guard, correction semantics, model fallback or external fallback changed in S2. Ollama and disabled external access remain code defaults; existing environment overrides were preserved.

## Baseline and actual verification

The full [pre-change baseline](live-scribe-s2-baseline.md) was recorded before S2 source changes, with every failed test name. Initial runner errors from missing required settings/timezone data were separated from application failures. The normalized runner uses synthetic required settings and already bundled IANA timezone files; no package was installed.

Pre-S2 normalized unittest result: **327 tests: 194 passed, 132 skipped, 1 failed** (7.222 seconds). The failure was the pre-existing stale migration-head expectation `j8f9a0b1c2d3` versus actual `o3e4f5a6b7c8`. The approved migration-test update now expects the new single head and reconstructs old test schemas without the new table.

Final unittest command, under that same normalized synthetic environment:

```powershell
.\venv\Scripts\python.exe -m unittest discover -s tests -v
```

Final result: **371 tests: 237 passed, 134 skipped, 0 failures/errors**, **20.739 seconds**. This includes all **124 S1.x tests** and **44 new S2 cases** (42 passed, 2 skipped). The two new skips are opt-in isolated PostgreSQL migration/repository tests. Existing skipped integration suites still require their separate PostgreSQL/LiveKit services.

Focused development runs: initially 35 cases with 32 passed, 1 failed, 2 skipped; the failure was an incorrectly shared fake credential between independent quota/health test cases. Assigning separate fake credentials preserved the real shared-limiter behavior. The same 35 cases then passed (33 passed, 2 skipped). Later cases and the safe-error/log-handler checks passed in final full discovery.

The unchanged six pytest-only suites were rerun using the same command as the baseline:

```powershell
.\venv\Scripts\python.exe -m pytest tests/test_schedule_slots_bug.py tests/test_schedule_slots_preservation.py tests/test_video_join_bug_condition.py tests/test_video_join_cors_bug.py tests/test_video_join_cors_preservation.py tests/test_video_join_preservation.py -q --tb=short
```

Result: **15 failed, 30 passed**, 21 warnings, **13.84 seconds**. Failed node IDs are **exactly the same 15** listed in the baseline; an explicit set comparison found zero new or resolved pytest failures. These schedule/video/token/CORS issues were not repaired by S2. The existing pytest ASGI audit path can attempt database logging; no LLM request occurs in those suites.

New coverage includes:

- Unchanged commit/refresh order, disabled flag, 201 response with failed scheduling, failure of the log handler, and no handoff after failed base commit.
- Ingest returning with a blocked fake provider, separate background sessions, safe scribe storage failure and next-segment recovery.
- Room-separated engines with a shared provider, coalesced hints, idle-only cache eviction and busy-cache preservation.
- Durable locks/cursor/status/ceiling reload, late earlier-sorting input, authoritative edits during inference, stale edit 409, visible storage failure and monotonic persistence.
- Doctor/room/reassignment permissions, patients/admin/receptionist denial, existing JWT/account checks, capability/flag behavior, since-version payloads and source IDs in JSON.
- Confirmed closure before finalize, nonblocking finalize with a slow fake provider, repeat-finalize idempotence, delayed input and the approved overlapping-session scope limit.
- Count/time ceilings, no timer retry after the ceiling, continued queue growth, explicit resume honoring cooldowns, and engine cancellation before shared-provider close.
- PostgreSQL-dialect migration compilation, exactly one table/current parent, guarded draft-only SQL writes, model registration and source-query scope. Runtime database tests remain skipped.

`compileall` and `git diff --check` also passed. Warnings include existing Pydantic/datetime deprecations and occasional asyncio debug timing messages. New tests use FakeLLM, mocks and fake storage; no real provider was called anywhere in S2.

## Migration verification limit

The actual Alembic mechanism was inspected and the new revision compiled/exercised offline. No deployment migration was run. `ACCOUNT_LOCK_TEST_DATABASE_URL` was absent, and the Docker Linux daemon was unavailable; no image/container was pulled, started or modified. **Real PostgreSQL upgrade/round-trip and transactional integration remain unverified.** Two explicit tests are supplied for an isolated PostgreSQL instance.

After configuring and verifying an intended database target, the repository's normal migration command from `tele/backend` is:

```powershell
.\venv\Scripts\python.exe -m alembic upgrade head
```

Keep the flag disabled until the intended migration and isolated integration checks are accepted. Disabling the feature preserves stored drafts; the migration downgrade explicitly drops only its draft table and is not part of application shutdown.

## Files changed for S2

New production files:

- `backend/alembic/versions/p4f5a6b7c8d9_live_scribe_drafts.py`.
- `backend/app/models/live_scribe.py`.
- `backend/app/repositories/live_scribe_repository.py`.
- `backend/app/services/live_scribe_service.py`.
- `backend/app/schemas/live_scribe.py`.
- `backend/app/api/live_scribe.py`.

Modified production/config files:

- `backend/app/core/config.py`, `backend/app/main.py`, `backend/app/models/__init__.py`.
- `backend/app/services/transcript_service.py`.
- `backend/app/services/live_scribe/config.py`, `engine.py`, `schema.py`.
- `tele/.env.example`: appended backend ceiling/cache settings only; preserved the pre-existing local edit.

Tests/docs:

- New `backend/tests/live_scribe_fixtures.py`, `test_live_scribe_service.py`, `test_live_scribe_api.py`, `test_live_scribe_persistence.py`, `test_live_scribe_deferral_limits.py`.
- Updated `backend/tests/test_account_migrations.py` for the approved new head and isolated legacy-schema reconstruction.
- New baseline and this report; integration-plan status updated.

Pre-existing S1.x changes and unrelated Dockerfile/video/frontend/lockfile edits were preserved. The transcript repository, existing summarize/diagnose bodies, video/token flow, worker/STT/VAD, patient-app and frontend source were not edited by S2.

## Remaining assumptions and risks

The one-process restriction, appointment/time transcript scope, missing worker flush/retry/session separation, process-local provider cooldown history, long-call context limits and model extraction limitations still apply. Pending input survives through persisted transcript/recovery, not through durable worker ownership. There is no background reconciler or guarantee of finalize if the frontend never requests it. A confirmed request seals only after successful inference through the eligible source cursor; it cannot prove absent worker buffers were flushed.

At the deferral ceiling, automatic work intentionally pauses until explicit closed-room finalize/resume. Cache saturation can temporarily deny new draft access while base ingest remains available. Production load/latency, real PostgreSQL migration/transactions, actual provider quality and frontend behavior are unverified in this slice. A final flag indicates successful processing through the cursor, not clinical correctness. Failed storage is reported; a doctor edit that returned 503 is not claimed durable.

S2 is reported and stopped. S3 frontend implementation requires the next approval.
