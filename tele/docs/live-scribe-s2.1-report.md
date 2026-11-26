# S2.1 — explicit active-call resume

Date: 2026-10-23 (Asia/Saigon). Backend implementation complete; stopped before S3. No real provider request or new dependency. No frontend, prompt, extraction contract, core snapshot schema, validation, grounding, provider adapter, database table/migration, or ingest change was made in this slice. The API request/response models were extended only for the requested operation and public flag.

## Behavior and API contract

The existing doctor-only route now accepts:

```json
{
  "room_name": "synthetic-room",
  "expected_version": 12,
  "operation": "resume"
}
```

Path: `PATCH /api/v1/calls/{appointment_id}/live-scribe`. No field/value is accepted on a resume request; extra keys and non-integer versions are rejected with 422. The existing responsible-doctor/account/room authorization is reused on every request, including cached engines. The operation is allowed during an active call and does not request finalize or complete the appointment.

Resume requires the deferral ceiling to be reached and the draft to be non-final. It resets the current visible episode: `consecutive_deferrals=0`, `deferral_started_at=null`, `deferral_elapsed_sec=0`, `deferral_limit_reached=false`, `deferral_limit_reason=null`. It preserves queued segments, draft text, locks, processed cursor, finalization intent and ordinary retry state. It never clears shared health cooldowns, quota cooldowns or RPM reservations. Existing provider backoff history is also retained.

The expected version is checked inside the engine's update lock. A stale request returns **409 `live_scribe_stale_version`**, including when a resume throttle is active. A current-version request without an eligible ceiling/final state returns **409 `live_scribe_resume_not_available`**, unless a prior successful resume is still throttling the room.

The limiter gained a non-reserving `peek` that uses the same admission calculation as `acquire`. Resume inspects the longest shared health/quota/RPM wait and the minimum interval, publishes the applicable status and remaining `retry_after_sec`, then schedules an owned engine timer. Actual inference still must acquire the normal shared limiter reservation. Inspection does not spend an RPM slot.

While health/quota cooldowns remain active, the PATCH response stays `waiting_provider`/`waiting_quota` with the remaining effective delay; health wait retains `error_code=provider_unavailable`. If only the minimum interval remains, status is `listening` with that delay. If ready, a zero-delay owned timer attempts queued work asynchronously. Resume does not wait for inference. A capped worker still retiring its persistence notification is allowed to finish before the new timer is installed, preventing it from cancelling the resumed timer.

Full public snapshots (GET/PATCH/finalize responses) now include **`can_resume`**, computed as `deferral_limit_reached and not final`. It is not added to the engine/extraction schema or stored JSON. Compact `since_version` unchanged responses retain the existing `{version, unchanged:true}` envelope; the client keeps its previous full snapshot. A successful resume advances the version and exposes `can_resume=false`. A subsequent ceiling can make it true again; final results expose false.

## Per-room throttle

New backend setting:

```dotenv
SCRIBE_RESUME_INTERVAL_SEC=30
```

This positive finite interval defaults to 30 seconds. Successful explicit resumes are tracked per room with a monotonic clock in the existing single-process manager. Repeated current-version requests during the interval return **429** with:

```json
{
  "detail": {
    "error_code": "live_scribe_resume_rate_limited",
    "retry_after_sec": 25.0
  }
}
```

The response also supplies a whole-second `Retry-After` header rounded up. A denied request changes no episode/version and makes no provider call. Failed/stale/ineligible attempts do not consume the successful-resume window. A resume whose subsequent storage callback fails is still throttled, since its in-memory episode/timer already changed; the existing storage warning/503 behavior remains.

Throttle entries survive idle-engine cache eviction, are pruned lazily after expiration, and are independent between rooms. There is no sweeper, new table or distributed coordination. They reset on manager/process restart, like the lean-v1 provider limiter. `can_resume` describes the ceiling/final condition; it does not imply that the separate click throttle has expired.

## Invariants retained

- Finalize still requires confirmed room closure and explicit request; active-room finalize remains 409. Resume does not seal a final draft.
- Edits/unlock do not resume capped work. Field locks and doctor text survive explicit resume.
- Transcript commit/handoff and ingestion isolation are untouched. No medical record, appointment completion or webhook is written by resume.
- Shutdown implementation/order is unchanged: cancel handoffs, close engines/timers/in-flight work, then close the shared provider.
- Feature-off dependencies still reject draft requests before constructing scribe work. Backend capability remains the sole frontend flag.

Before/after SHA-256 checks matched for all **15 protected files**: prompt, core/extraction snapshot schema, validation, grounding, provider adapters/base, transcript service/repository, live-draft model/repository/migration and both fixtures.

## Changed files

- `backend/app/core/config.py`: validated resume interval setting.
- `backend/app/schemas/live_scribe.py`: discriminated resume payload and public `can_resume` field.
- `backend/app/services/live_scribe/rate_limiter.py`: non-reserving shared admission inspection, with existing acquisition semantics retained.
- `backend/app/services/live_scribe/engine.py`: explicit versioned request-resume method; existing automatic/ordinary retry paths unchanged.
- `backend/app/services/live_scribe_service.py`: PATCH dispatch, per-room throttle and derived public flag.
- `backend/tests/live_scribe_fixtures.py`: default test setting only.
- `backend/tests/test_live_scribe_s21.py`: 18 new offline tests.
- `tele/.env.example`: documented backend resume interval; retained the pre-existing external-provider override.
- Integration-plan status and this report. Existing unrelated/S1.x/S2 worktree changes were preserved.

## Real test results

Runner: the S2 baseline's normalized synthetic required settings, feature/external defaults off, and existing bundled timezone directory. No packages or integration services were installed. New provider interactions use FakeLLM and fake storage only.

Focused tests:

```powershell
.\venv\Scripts\python.exe -m unittest tests.test_live_scribe_s21 tests.test_live_scribe_service tests.test_live_scribe_api tests.test_live_scribe_deferral_limits -v
```

**53 passed**, zero failures/errors, **5.415 seconds**. Two further lifecycle cases were then added; all **18 S2.1 tests passed** in **1.993 seconds**.

Full unittest discovery:

```powershell
.\venv\Scripts\python.exe -m unittest discover -s tests -v
```

**411 tests: 277 passed, 134 skipped, zero failures/errors**, **13.104 seconds**. The new tests cover active-room asynchronous resume; shared health/quota/RPM waits and non-reserving inspection; minimum interval; throttle/window/configuration; per-room isolation and eviction; role denial; atomic stale-version checks; payload strictness; can-resume transitions; lock/edit/unlock behavior; retiring-worker notification race; and resumed-timer/provider shutdown ordering. Existing ingestion/finalize tests also passed.

Six pytest-only suites, rerun exactly as requested:

```powershell
.\venv\Scripts\python.exe -m pytest tests/test_schedule_slots_bug.py tests/test_schedule_slots_preservation.py tests/test_video_join_bug_condition.py tests/test_video_join_cors_bug.py tests/test_video_join_cors_preservation.py tests/test_video_join_preservation.py -q --tb=short
```

**15 failed, 30 passed**, **23 warnings**, **10.02 seconds**. An explicit set comparison against [the S2 pre-change baseline](live-scribe-s2-baseline.md) found **zero added and zero removed failed node IDs**: the same 15 schedule/video/token/CORS failures remain. The warning count is 23 versus 21 in that baseline; there is no failed-test-set difference. These out-of-scope failures were not repaired. The stale pre-S2 migration-head unittest assertion was already repaired in S2 and remains passing here.

`compileall` for changed Python files and `git diff --check` passed. One malformed initial shell invocation failed before launching Python; it is not counted as a test run. The commands/results above are the actual completed runs. Host-temp raw logs were not committed.

## Assumptions and remaining risks

Lean v1 still assumes one backend process. Explicit-resume throttles/provider cooldown history reset on restart and do not coordinate replicas. There is no active-call automatic reconciler. The approved appointment/time transcript scope, missed worker flush/retry/session-separation limitations, database integration skips and model extraction limits remain unchanged. No real-provider latency or production database behavior was verified in this slice. Resume can encounter another ceiling; it neither guarantees provider recovery nor establishes clinical correctness.

S2.1 is reported and stopped before S3.
