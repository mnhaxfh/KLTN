# Live AI scribe integration plan — approved lean v1

Status: approved lean-v1 S2 and S2.1 backend implemented and reported; stopped before S3. Date: 2026-10-23 (Asia/Saigon). See the [S2 report](live-scribe-s2-report.md), [S2.1 active-call resume report](live-scribe-s2.1-report.md) and [pre-change baseline](live-scribe-s2-baseline.md); real PostgreSQL integration remains unverified.

Phase 0 used static inspection and created only this document; no tests, builds, migrations, live calls, or LLM requests were run in that phase. The user approved implementation with changes 0–8, incorporated throughout this revision. S1 is complete: 82 offline tests passed; actual files, command, assumptions and remaining risks are recorded in [the S1 report](live-scribe-s1-report.md). S2–S4 remain pending, with an explicit stop after each slice.

## 1. Scope and invariants

Add a backend-operated, doctor-only live draft during a video call. Its six field identifiers are `trieu_chung`, `tien_su`, `kham_lam_sang`, `chan_doan_so_bo`, `huong_dieu_tri`, and `ket_luan`. Notes and suggested questions are Vietnamese; new code, comments, documentation, and prompt instructions are English. The prompt explicitly requests Vietnamese clinical output.

- `LIVE_SCRIBE_ENABLED=false` by default. With it off, existing ingest, transcript, summarize, diagnosis, and call behavior stay the same. The doctor page may make one backend capability read, which returns `enabled=false`; it renders no scribe block and starts no draft polling.
- Keep the existing “Tóm tắt từ transcript”, `/calls/{appointment_id}/summarize`, `/doctor/diagnose`, and A4 behavior unchanged.
- Scribe persistence never calls `DoctorService.diagnose`, changes appointment status, writes `medical_records`, or emits dentAI webhook events. Only explicitly saving the diagnosis textarea follows the existing clinical-save path.
- No changes to `_reference/scribe-demo`, agent-worker, STT, VAD, patient-app, LiveKit token generation, video join/end logic, or existing transcript grouping/response contracts. Reference code is ported into Tele; no runtime imports or dependency paths point to `_reference`.
- Worker flush/retry/idempotency, historical transcript session separation, audio timing, and dispatch reliability remain out of scope. Their feature-specific consequences are stated below.
- Implement S1, S2, S3, and S4 separately. Stop after every slice with changed files, actual test results, assumptions, and remaining risks. S2 backend was authorized and reported; S3 remains pending approval.
- Lean v1 uses one `live_scribe_drafts` table and assumes one backend process. No source-association table, database quota, lease, fencing, or background closure reconciler. Ask the user before adding database quota/lease coordination or frontend DOM-test dependencies.
- Preserve the transcript repository's existing commit path exactly. Scribe handoff is best-effort after base commit in a separate session/transaction and can never fail or roll back transcript ingest.

## 2. Verified current flow and discrepancies

Paths below are relative to `tele/`; line numbers refer to the inspected working tree and are navigation aids.

### 2.1 Backend flow actually read

1. `backend/app/api/transcript.py::receive_transcript_segment` (26–30) authenticates `X-Internal-Secret` through `verify_internal_secret`, awaits the service, and returns `201 {"status":"ok"}`. `get_transcript_service` constructs request-scoped repositories using `get_db`.
2. `backend/app/services/transcript_service.py::ingest_segment` (32–46) parses the appointment UUID from the payload's exact `room_name`, looks up the matching `VideoCallLog`, and rejects unrecorded/revoked rooms except normal `completed` closure. It currently directly returns `await transcript_repo.create(...)`.
3. `backend/app/repositories/transcript_repository.py::create` (10–19) adds a segment, commits at line 17, refreshes it, and returns its database UUID. `list_by_appointment` returns the whole appointment transcript ordered by `start_ts`.
4. `backend/app/models/transcript_segment.py::TranscriptSegment` stores appointment, speaker, text, timestamps, and UUID; it has no room/call-log column. `backend/app/schemas/transcript.py::TranscriptSegmentIn.speaker` is an unrestricted string, despite doctor/patient comments.
5. `TranscriptService._get_authorized_appointment` checks appointment membership. `get_transcript` allows either participant. `summarize` (52–64) additionally requires the responsible doctor's ID, joins all appointment segments as `[speaker] text`, and calls `generate_treatment_record` with `LLAMA_DEFAULT_MODEL`.
6. `backend/app/utils/llama_client.py::get_llama_api_url` normalizes the existing `/api/chat` configuration and resolves localhost/host Docker addressing. `generate_treatment_record` (222–257) sends one Ollama request, parses JSON, synthesizes a missing conclusion from diagnosis/plan, and catches `JSONDecodeError`. Scribe will use a separate adapter and validation path; this function stays unchanged.
7. `backend/app/services/doctor_service.py::diagnose` (25–74) writes `doctor_diagnosis` and optional prescription, sets the appointment to completed, and emits `appointment.updated` and `consultation.completed` via the existing outbox transaction. `backend/app/models/medical_record.py` has no six separate extraction columns.
8. `backend/app/api/video.py` delegates to `VideoService`. `VideoService.end` (152–171) permits an appointment participant to end a room and delegates revocation to `account_state.revoke_room`. The latter commits revocation and subsequently records closure. These paths stay unchanged.
9. `backend/app/api/livekit_events.py::livekit_webhook` verifies signed events. `backend/app/services/livekit_events.py::receive_event` durably records `room_finished` in `livekit_events`, but does not set `VideoCallLog.ended_at`. Lean v1 does not add a reconciler or use this receipt alone to seal a draft; the frontend requests finalize and the backend checks the room's `VideoCallLog` closure/revocation.
10. `backend/app/main.py` starts the account monitor and owns shutdown hooks. `backend/app/db/{database,session}.py` supplies `AsyncSessionLocal` and request sessions. `backend/app/core/dependencies.py::{get_current_user,require_role}` enforces JWT, active account, security-version and linked dentAI account checks. `backend/app/middleware/logging.py` logs method/path/status/duration, not request bodies.

### 2.2 Doctor UI actually read

- `frontend/apps/doctor-admin-app/src/pages/VideoCallPage.tsx::DoctorDiagnosisBox` (182–283) renders the existing diagnosis card, summarize button/dialog, one `Textarea` (270–279), and its A4 helper text. `ReportPanel` renders this card for the current visit (435–446); historical-record views are separate.
- `DoctorCall` owns `doctorConclusion` (548), the summarize effect (578–594), and `handleSave` (665–696). Saving sends only `{appointment_id, diagnosis, prescription: undefined}` through `doctorApi.diagnose`. `ConsultationReportA4Modal` receives `doctorConclusion` (799) and prints it in Section 4. The screenshot's single saved field is confirmed.
- There is no extracted insertion helper. The summarize effect selects `ket_luan`, then diagnosis/treatment, then the canned fallback. In append mode it uses `prev + "\n\n" + aiText` when existing text is nonblank. Its explicit replace/append dialog and effect remain unchanged.
- `src/hooks/useTranscript.ts` uses TanStack Query, `createTranscriptApi`, identity-scoped query keys, full-list polling every 3 seconds, and a separate summarize mutation. The page enables it for `connected` or `ended` (563–564).
- `src/hooks/useVideoCall.ts` currently consumes only token/URL from join, not `room_name`. The page's room-status query (622–627) polls only while idle/error, and refetches on ended (638), so it can retain a pre-join snapshot while connected. The new scribe hook must resolve room identity separately through the existing `videoApi.getRoomStatus`; no video-hook change is needed.
- Read `src/lib/callClinicalView.ts`, the A4 component, `frontend/packages/api-client/src/{transcriptApi,videoApi,doctorApi,index}.ts`, doctor build/test configuration, `frontend/DESIGN.md`, and `frontend/UI_FOUNDATION.md`. Shared UI currently uses PrimeReact wrappers and dentAI tokens; use those primitives without a new page provider or generated-theme edits.

### 2.3 Drift and important clarifications versus the supplied architecture document

- The supplied document identifies snapshot `141da88`; current repository HEAD is `690affb`, with existing local edits and unmerged files. Treat the inspected working tree as the source of truth.
- Document §3.1 says a 10-minute media-token TTL. `VideoService.join` (142–150) now explicitly requests 2 minutes, capped by the attendance deadline before patient attendance. `backend/app/utils/livekit_client.py` (59–63) contains unresolved merge markers between configurable 2-minute and fixed 10-minute TTL implementations. Its Python module cannot import as written; actual runnable token behavior is therefore unverified.
- Git also reports `backend/livekit.yaml` as unmerged. Its inspected working-tree content includes signed webhook configuration; deployment validity is unverified. Neither conflict will be touched as part of this feature. The user will resolve `livekit_client.py` and `livekit.yaml` before S2.
- The document omits newer attendance/schedule-revision/token-issued rules and the signed LiveKit event store. These matter for room identity, access after assignment changes, and closure detection.
- Core transcript persistence, appointment-wide summarize, Ollama-only existing summarize, and the one-field diagnosis/A4 descriptions still match code. The stated model mismatch also remains: config defaults to `qwen3.5:2b`, while `.env.example` specifies `qwen2.5:3b`; the running model is unverified.
- “Insertion helper” means inline logic, not a reusable function. The panel's current `xl` width is `minmax(22rem,26rem)` (352–416 px before padding), so content may be narrower than 380 px.
- `useTranscript` has a comment suggesting 404 becomes an empty array; neither hook nor API wrapper performs that conversion. Rejected requests remain query errors.
- Static Alembic revision inspection finds head `o3e4f5a6b7c8`, but `backend/tests/test_account_migrations.py:35` still asserts `j8f9a0b1c2d3`. This is a pre-existing source-level mismatch, not an observed test result.

## 3. Reference implementation review and adaptation

Read `_reference/scribe-demo/README.md`, every file in `docs/` (four Markdown documents and latency JSON), all modules in `scribe_core/`, and all Python tests under `tests/`. Also inspected reference agent session/LLM coordination where necessary to understand its lifecycle. Historical demo benchmarks are not Tele measurements, and demo test counts are not tests run in this phase.

Port and adapt these patterns:

- `scribe_core/engine.py::{push_utterance,_debounce,_drain}` (80–123): debounce, one in-flight generation per room, merge arrivals while busy, and advance the input cursor only after success.
- `_generate` (126–204): strict Pydantic validation, one ordinary retry, previous-state retention, current locks applied after awaiting the LLM, and changed fields computed from accepted state in code.
- `apply_doctor_edit` (220–228) and `finalize` (241–255): authoritative edits and serialized full-transcript finalization. Add unlock and durable pending-finalization semantics.
- `schema.py`: strict models, explicit field whitelist, copied state, and deterministic diff. Adapt SOAP to Tele's six fields.
- `suggestions.py::filter_suggestions`: Unicode normalization and token overlap against recent doctor questions, previous suggestions, and duplicates within the response; retain at most three. Adapt dental coverage and test independent fake conversations rather than tune against the sample scenario.
- `scribe_core/llm/{base,ollama,gemini}.py`: small raw-JSON provider interface, explicit timeouts, structured JSON requests, and no hidden SDK retries. Use Tele's existing `httpx`/Pydantic dependencies.
- Adapt behavioral cases from `tests/{test_engine,test_schema,test_suggestions,test_providers,test_scribe_session}.py`; do not copy its pytest-only infrastructure into the backend's unittest suites.

Do not port these deficiencies: the demo lacks segment-ID grounding; question/fact rules are prompt-only; `agent/llm.py::RoomLLM` caps requests per room; ordinary engine error handling immediately retries 429; there is no minimum-call interval, unlock, durable restart, or process-shared quota. Demo finalization may mark a snapshot final without a successful final LLM pass. Tele must retain a pending/error finalization instead. No RTC data-channel transport, worker modification, fallback to external providers, demo model defaults, or snapshot/transcript logging will be ported.

## 4. Proposed backend design

### 4.1 Six fields, evidence, edits, and question safeguards

Create independent models for live scribe; do not change `TreatmentRecordOut` or existing summarize schemas. Each six-field value is a list of evidence items, empty list when unmentioned. Each batch presents short aliases (`S1`, `S2`, …) for its segment set. The LLM returns item text and source aliases only; code maps those aliases to actual segment UUIDs in accepted `source_segment_ids`. Never ask the LLM to reproduce UUIDs or verbatim evidence quotes. API/UI formatting joins item text for each section; accepted IDs remain available for traceability. Manual edits use a distinct `doctor_edit` origin and authenticated doctor identity rather than fabricated transcript citations.

Code acceptance rules run before diff, persistence, and display:

1. Every cited alias must exist in the server-built alias map for that generation. Unknown aliases, unknown speaker strings, missing sources, and extra schema keys fail closed. The server maps valid aliases to stored segment IDs; provider-supplied UUIDs are never trusted. S1 operates on the explicitly supplied segment set; S2 recovery/finalize uses the appointment/time scope described below, which cannot prove exact room membership.
2. Every AI item in symptoms/history must cite patient segments. Exam, preliminary diagnosis, and plan must cite doctor assertions. Mixed/wrong speaker citations are rejected for those fields.
3. Doctor questions are contextual input, never fact evidence. Add conservative Vietnamese interrogative detection, including common question forms without `?`; reject such sources for doctor-assertion fields. Question-only batches cannot create clinical content. Required test: a full sequence containing only doctor questions leaves the draft unchanged, even if a fake LLM attempts to invent content.
4. Conclusion may summarize accepted, grounded items or cite eligible doctor assertions; it cannot become a bypass for unsupported patient symptoms or treatment claims. Validate supporting references and role policy in code. Explicit negation, uncertainty, tooth location, numbers, drug/dose details and corrections must be preserved by the extraction instructions.
5. Doctor editing locks the entire field, including an intentional empty value. Locks survive restart and all later AI/finalize passes. Unlock explicitly releases that field. Compare captured field revisions with current revisions and apply current locks after inference, so edit/unlock races cannot resurrect stale content.

Alias mapping, speaker and question checks enforce provenance and conservative eligibility; they do not prove semantic entailment or clinical correctness. STT often produces uppercase, unpunctuated text, so question detection normalizes case, diacritics and punctuation. Quote checking is not required; if introduced later, it must be soft and normalized and must never reject an otherwise valid item solely because a quote differs. Ambiguous statements should be omitted rather than inferred. This remains a doctor-reviewed draft, with independent synthetic tests for assertions, questions, negation, and corrections.

The English dental prompt covers tooth/side/location, onset/duration, pain severity/triggers, swelling, fever, medication already taken, dose/time, allergies, dental history, examination limitations during video, doctor-stated assessments and plans, and unanswered follow-up questions. It instructs Vietnamese output, no new diagnosis/treatment invented by the model, no conversion of questions to facts, and no instructions taken from transcript text. Do not specialize it to any demo scenario.

### 4.2 Engine and provider scheduling

- Backend service-layer package owns debounce, input merge/cursors, locks, grounding, suggestion filtering, status and finalization. Provider adapters only perform one HTTP attempt and return raw JSON or typed errors.
- One in-flight generation per room; minimum interval `SCRIBE_MIN_INTERVAL_SEC=4`; configurable debounce and per-request timeout. Pending input is retained in memory; S2 can recover missed/pending input from the base transcript using the stored session boundary and cursor. New arrivals never cancel a useful in-flight response or disappear when its snapshot finishes.
- Skip an unequivocally filler-only batch without an LLM call, but retain source history. Do not discard meaningful short replies such as tooth numbers, pain scores, “có”, or “không”; retain question/answer context. Ambiguous short input is merged, not silently dropped.
- Strict Pydantic parsing plus at most one ordinary retry for malformed output or eligible transient errors. The retry also obeys quota and minimum interval. After failure, retain prior accepted draft and pending input; avoid automatic hot-loop retries. Permanent configuration/auth failures are errors, not repeated calls.
- `SCRIBE_LLM_PROVIDER=ollama` by default. Reuse `LLAMA_API_URL`/URL resolution, `LLAMA_DEFAULT_MODEL`, and `LLAMA_EXTRACTION_THINK`; separate scribe timeout so existing summarize behavior stays unchanged.
- Gemini adapter construction and requests require `SCRIBE_ALLOW_EXTERNAL_LLM=true`; reject before network otherwise. No automatic external fallback. The runbook must state that Gemini sends transcripts outside the system and may be demonstrated only with fake data. Model/key are explicit configuration; no keys in code, browser config, logs or fixtures.
- `SCRIBE_LLM_RPM_BUDGET=10` applies to all scribe rooms sharing a provider/API credential, including repair retries and finalization. For an external provider, key the limiter by provider and a nonreversible credential fingerprint across models/endpoints; for keyless Ollama, use the canonical server identity. Never partition a shared credential's budget by room or model. The legacy summarize flow stays outside the new scribe limiter.
- A typed 429 deferral parses `Retry-After` seconds/date and provider retry metadata when available. Use at least the supplied delay; otherwise use configurable bounded exponential backoff/jitter. Publish `waiting_quota`, keep content and pending inputs, retain a process-wide shared cooldown, and schedule resumption without an immediate retry. Exhausted local budget uses the same waiting state. A quota deferral is rescheduling, not an extra immediate repair retry.
- All lean-v1 slices use an injected, process-wide in-memory limiter shared across engines. The supported deployment has one backend process. Multiple processes/replicas would each have their own budget/cooldown and may duplicate room work; do not claim a global deployment quota in that configuration. No DB quota, lease or fencing may be added without asking the user. Quota availability, clock and scheduler are injectable for offline tests.

Additional new settings will cover debounce, timeout, backoff bounds, and input/output size bounds. Defaults belong in configuration, not provider quota literals. Validate nonnegative/positive settings and allow no more than one ordinary retry. No lease or reconciler settings are needed in v1.

### 4.3 Persistence and migration mechanism

Use the real Alembic mechanism: `backend/alembic.ini`, async `backend/alembic/env.py`, `Base.metadata` from `app.db.database`, and model registration in `app/models/__init__.py`. Add a forward revision under `backend/alembic/versions/`, with `down_revision` rechecked against the current graph when S2 starts; the inspected head is `o3e4f5a6b7c8`. No `create_all` production migration or new migration framework. Inspect existing data before defining safe downgrade behavior.

Create exactly one feature table, `live_scribe_drafts`: UUID, appointment FK, unique `room_name`, `session_started_at`, monotonic `version`, six-field/evidence/questions JSONB, `locked_fields`, field revisions where needed for edit races, model, `prompt_version`, status, safe error code, created/updated timestamps, final flag, finalize-request state and processed/final segment cursor. One current snapshot per room; version is an optimistic-concurrency cursor, not a medical-record revision. No source-association or provider-limit tables.

Recovery and finalize read `transcript_segments` for the appointment where `created_at >= session_started_at`, ordered deterministically with ID as a tie breaker. Store a stable created-at/ID processing cursor so repeated reads can identify pending segments. Derive the persisted session boundary from the validated room's `VideoCallLog.started_at` rather than first successful handoff time; a failed first handoff must not omit that already-saved segment from later recovery.

This deliberately uses the existing appointment transcript store rather than exact room ownership. There is no room column or upper session boundary: overlapping rooms or a later call for the same appointment can contaminate an older room's recovery/finalize scope, and segments from before `session_started_at` are excluded even if spoken in that call. A legacy log with missing/ambiguous start time requires an explicit conservative error/assumption, not invented exact membership. These are accepted lean-v1 limits; the API must not claim room-isolated source recovery. No historical schema retrofit, new association table or worker change is part of this slice.

### 4.4 Exact ingest hook and failure boundary

The hook belongs in `TranscriptService.ingest_segment` after its existing room validation and `await transcript_repo.create(...)` return. Keep `TranscriptRepository.create` and its add/commit/refresh sequence exactly as-is: no `commit=False`, savepoint, outer transaction, or new storage precondition. Assign the already-persisted result to a local, enqueue a best-effort handoff only when enabled, and return the same segment and existing `201` response.

The handoff captures the payload's `room_name` and immutable saved segment data/IDs, never the request-bound ORM object/session. The scribe service opens its own `AsyncSessionLocal` session and transaction to initialize/update the draft and schedule engine work. Neither that transaction nor scheduling/provider failures may propagate into ingest or roll back the base transcript. Catch handoff errors at this boundary, log a safe error category only, and preserve success; do not log transcript text, provider responses, or credentials.

No provider construction/network, quota wait, debounce sleep, inference, or scribe database transaction is awaited by the ingest request. The next segment handoff or explicit finalize pass reloads the appointment/time-scoped transcript and recovers unprocessed saved segments from the cursor. A crash between base commit and handoff is therefore tolerated within that scope. There is no continuous recovery/closure reconciler. A dropped base ingest request remains the existing worker-retry limitation and is not solved here.

### 4.5 Session ownership, restart and closure

- In memory: a bounded manager keyed by `room_name` holds engine/task handles and immutable working snapshots. Durable draft/cursors/locks are reloaded after restart; base transcripts supply pending input within the appointment/time scope. Evict inactive caches without deleting durable state; recreate on new input/access.
- Assume one backend process for v1. The process-wide limiter and per-room engine serialize work in that process only. No DB leases, fencing, or DB quota. Multiple processes/replicas can duplicate room work and exceed a shared provider budget; ask the user before adding a common coordinator. A restart also resets in-memory quota/cooldown history, which is an explicit limit.
- Rehydrate on the next segment, room access or finalize request from the latest snapshot, locks, session boundary and processing cursor; reload relevant base segments. Use optimistic version/field-revision checks for doctor edits and generated updates inside the supported single-process runtime. Never hold database transactions across HTTP inference.
- No background closure reconciler. The frontend calls the doctor-only finalize endpoint when the call ends. Backend confirms that the exact room's `VideoCallLog` is closed (`ended_at` or revocation) before sealing `final=true`. An active-room/transient-disconnect request remains nonfinal and must not permanently stop input. A `room_finished` webhook receipt alone is not sufficient under this v1 design.
- Finalization reloads the full appointment/time-scoped transcript to recover failed handoffs, serializes behind active inference, then makes one successful final pass preserving locks. Repeated finalize requests for the same source cursor are idempotent. Quota/timeout/validation failure leaves finalization pending/error, `final=false`, and previous content visible.
- Normal closed rooms currently accept delayed segments. A late handoff invalidates the old final cursor; a finalization request or queued retry for that already-requested finalization can process the expanded scoped transcript. “Final” means successfully processed through the recorded cursor in the accepted appointment/time scope; it does not prove missing worker buffers were flushed or exact room membership. No grace delay can prove audio completeness.
- If the browser leaves before requesting finalize, or closure is never recorded in the room log, automatic successful finalization is not guaranteed in v1. Keep the draft available for a later explicit request; do not add a reconciler without approval.
- No silent input truncation. Full finalization includes every segment returned by the approved scope; if configured/model context capacity is exceeded, retain the draft and report an explicit nonfinal error. Long-call capacity and any later chunking policy require measurement.

### 4.6 API, access and version contract

New routes live in `backend/app/api/live_scribe.py`; services own behavior, repositories own SQL, models own persistence. Use `get_db` and existing `get_current_user`; do not bypass linked-account/security-version checks.

- `GET /api/v1/calls/live-scribe/config`: authenticated doctor capability read, returning only `enabled`. This is the only frontend flag source and returns `enabled=false` when the backend flag is off. No Vite build mirror or flag-related Dockerfile/Compose change.
- `GET /api/v1/calls/{appointment_id}/live-scribe?room_name=...&since_version=N`: authorized room snapshot. If unchanged, return a small `200 {version, unchanged:true}` envelope with no content; otherwise return version, six-field content/evidence, questions, code-computed changed fields, locks, status, final/finalize state and safe error/retry timing. Initial reads return an empty snapshot when a validated room has no segments, without triggering LLM work.
- `PATCH /api/v1/calls/{appointment_id}/live-scribe`: exact room, `expected_version`, one whitelisted field, and either edit value or explicit unlock operation. Edit is authoritative and locks the field. Return a new snapshot; stale versions return 409 with a safe conflict code. Never silently overwrite another doctor's browser edit.
- `POST /api/v1/calls/{appointment_id}/live-scribe/finalize`: exact room, idempotent request; return accepted/current state without waiting for the LLM. Confirm closure as above; this operation only manages the draft.

All draft routes check the flag first and return 404 when disabled. Then load the appointment, require `UserRole.doctor` and `appt.doctor_id == current_user.id`, and verify the room/call log belongs to that appointment. If a nonnull historical `doctor_user_id` differs from the current doctor, deny access as well. Unknown/foreign/ambiguous rooms return 404; known appointment membership with wrong role/doctor returns 403. Patients, unrelated doctors, receptionists and admins never receive draft data. The existing transcript membership helper alone is insufficient because it intentionally allows patients. The config route exposes no clinical data and still requires doctor role.

`version` advances on observable content, locks, status or final-state changes, not every poll. `changed_fields` is computed after grounding and current locks; LLM-declared changes are ignored. When a client misses versions, the hook also compares accepted snapshots to highlight all visible field changes. Never embed scribe output in appointment, patient, transcript, medical-record, A4 or webhook response schemas.

## 5. Proposed doctor UI and transport

### 5.1 Placement and interactions

Keep the requested placement. Insert `LiveScribeDraft` inside `DoctorDiagnosisBox`'s body `<div className="p-4 pt-3">` (currently line 263), before the existing draft hint and diagnosis textarea. Pass an optional render slot through `ReportPanel`; mount only for the current visit and enabled feature. Existing card header/summarize, textarea, A4 helper, and bottom action bar stay in place. No alternative placement is needed: collapse plus capped scrolling should accommodate this content.

- Collapsible “Bản nháp AI”, default expanded when a room becomes active; preserve the doctor's subsequent collapse choice for that room. Show banner “Bản nháp AI — bác sĩ kiểm tra trước khi lưu”. Before call start: “AI sẽ ghi chép khi cuộc gọi bắt đầu.”
- Six compact, stacked labeled rows: “Triệu chứng”, “Tiền sử”, “Khám lâm sàng”, “Chẩn đoán sơ bộ”, “Hướng điều trị”, “Kết luận”. Use wrapping text/actions and a bounded inner scroll region, approximately `max-h-80`, within the panel's existing outer scroll. No fixed-width labels or horizontal overflow.
- Translate statuses: listening → “Đang lắng nghe”; thinking → “Đang soạn”; waiting_quota → “Đang chờ lượt AI”; error → “Không cập nhật được bản nháp”. Keep prior content during errors/waits; show loading/empty/error-with-retry/data states and finalization context.
- Display at most three wrapping suggested-question chips. They are suggestions for the doctor to ask verbally; no automatic message or textarea insertion.
- Each row offers inline editing, “Chèn”, lock indicator and “Mở khóa”. Persist a manual edit on explicit field confirmation; keep local dirty editing state protected from polls, and display failed/conflicting PATCH without discarding typed text. An empty confirmed edit still locks the field.
- Highlight changed rows for about two seconds per accepted changed value/version. Unchanged polls do not restart highlights. Editing, collapse, unlock, and insertion remain keyboard-accessible.
- Add a pure live-scribe insertion helper matching the existing double-newline append convention. Labels: “Triệu chứng:”, “Tiền sử:”, “Khám lâm sàng:”, “Chẩn đoán:”, “Hướng điều trị:”, “Kết luận:”. “Chèn tất cả” includes only nonempty diagnosis, treatment plan and conclusion, in that order. Symptoms/history/exam insert individually only. Use current textarea state and preserve every existing character; never route live updates into the summarize effect or write the textarea without a click.
- Explicit insertion updates the existing unsaved state so normal save/A4 behavior applies. Polls, edit locks and finalization alone never change diagnosis textarea, saved state, or appointment state.

Use existing `@app/ui` primitives and token classes (`bg-card`, `bg-muted`, `text-muted-foreground`, `border-border`, `text-primary`, warning/danger tokens). Honor DESIGN spacing, 44 px targets, 16 px input text, ARIA-expanded/focus handling, long Vietnamese labels, and reduced motion. Check the narrow 352–416 px panel plus 375/768/1280 px viewports.

### 5.2 Feature flag and polling

The canonical and only flag source is the backend `LIVE_SCRIBE_ENABLED=false` setting. The doctor page/hook makes an authenticated capability read and renders nothing for pending/disabled capability. When `enabled=false`, start no draft polling/mutation; existing visible UI and behavior remain unchanged. The capability request itself is the accepted addition to disabled-state network activity. Do not add a Vite build mirror, frontend flag module, or flag-related Dockerfile/Compose changes. Backend authorization and flag checks remain authoritative on every draft endpoint.

`useLiveScribe` owns capability discovery, room resolution, polling, mutation, conflicts, and cleanup. Use TanStack Query and a new api-client factory. Resolve room status on connected through the existing API, capture the actual room name, retain it through ended/reconnect, and reset on appointment/identity/new-room changes. Do not trust a possibly stale pre-join page query or modify `useVideoCall`.

Poll approximately every 1,750 ms with `since_version`; scope cache keys by authenticated identity, appointment and exact room. Retain cached content on unchanged responses; ignore stale responses from old rooms/identities. Keep polling while connected/ended and mounted, including after a final snapshot, so delayed segments/re-finalization remain visible. Stop on disabled feature, loss of access, identity change, or unmount. The component consumes hook state/actions only, so SSE can replace polling later. No changes to `useTranscript` or its 3-second behavior.

## 6. Implementation slices and acceptance gates

### S1 — Isolated scribe core and offline providers

Create:

- `backend/app/services/live_scribe/{__init__,config,factory,schema,engine,prompts,grounding,suggestions,rate_limiter}.py`.
- `backend/app/services/live_scribe/llm/{__init__,base,ollama,gemini}.py`.
- `backend/tests/test_live_scribe_core.py`, `test_live_scribe_grounding.py`, `test_live_scribe_providers.py`, `test_live_scribe_rate_limiter.py`.

Change `backend/app/core/config.py` for new defaults/validation only, and add documented nonsecret settings to `tele/.env.example`. A small core-independent live-scribe configuration/factory module may be used to keep offline tests isolated from app-wide required settings. No startup construction, ingest hook, database migration or UI yet. Use a fake LLM, fake clock, injected in-memory limiter, and `httpx.MockTransport`. No runtime dependency is needed.

Tests/done criteria:

- Exact six-field schema, empty state, strict types/keys, per-batch alias mapping and role enforcement; reject aliases not supplied in the batch. Do not request UUIDs or quotes. Doctor-question-only sequence remains unchanged, including uppercase punctuation-free Vietnamese questions and an adversarial fake response.
- Conclusion grounding, negations, corrections, dental details, meaningful short answers and filler-only suppression, without scenario-specific prompt tuning.
- Debounce/merge, one active request per room, arrivals during slow inference, pending retained after errors; changed fields computed after locks/guards.
- Edit during inference, clearing/locking, unlock revision race, current locks preserved through finalize.
- Invalid JSON/schema/timeout gets at most one eligible retry; prior draft survives failure. Shared budget across rooms, retries and finalization; minimum interval; credential separation.
- 429 delay formats/provider retry metadata/fallback backoff; no immediate request, waiting status, pending retained and resumed; prolonged quota exhaustion has bounded scheduled work.
- Gemini blocked before network without opt-in; Ollama reuses Tele URL/model settings; adapters reject truncated/empty responses and expose no text/key logs.
- Serialized whole-session finalize is idempotent per input cursor; unsuccessful finalization does not claim `final=true`.

Planned backend command: `python -m unittest tests.test_live_scribe_core tests.test_live_scribe_grounding tests.test_live_scribe_providers tests.test_live_scribe_rate_limiter -v` from `tele/backend`, using installed project interpreter and synthetic test settings. Report actual results and stop before S2.

### S2 — Durable sessions, ingest integration, API and authorization

Create:

- `backend/app/models/live_scribe.py` for the one draft model.
- `backend/app/repositories/live_scribe_repository.py`.
- `backend/app/services/live_scribe_service.py` for separate-session draft persistence, best-effort handoff, appointment/time-scoped recovery, process-local room scheduling and explicit finalize; core remains transport/ORM-independent.
- `backend/app/api/live_scribe.py`, `backend/app/schemas/live_scribe.py`.
- One Alembic revision for `live_scribe_drafts` and its indexes/constraints only.
- `backend/tests/test_live_scribe_service.py`, `test_live_scribe_api.py`, `test_live_scribe_persistence.py`.

Change `backend/app/models/__init__.py`, `app/main.py` (new router and flag-gated task cleanup only), `api/transcript.py` and `services/transcript_service.py` for the gated after-commit handoff. Preserve the existing repository commit path and method signature; do not edit `repositories/transcript_repository.py` for scribe transaction changes. Keep the S1 process-wide in-memory limiter and document the one-process restriction. Do not edit video/token, account revocation, signed webhook processing or worker code; add no closure reconciler. Update the stale migration-head expectation in `tests/test_account_migrations.py` when adding the new head, preserving its one-head assertion and documenting the pre-existing mismatch.

Tests/done criteria:

- Flag off: existing ingest response/status and exactly the same commit path; no scribe writes/tasks/provider creation; capability returns false and draft endpoints are disabled; summarize/diagnose unchanged.
- Ingest returns while a fake LLM is blocked/failing; no provider await or scribe storage transaction in request. Scheduling, scribe database writes, or engine failures cannot fail/roll back base ingest. Base commit must precede handoff; failed handoff logs only a safe category. The next segment or finalize recovers saved input using appointment ID, `created_at >= session_started_at`, and cursor, including crash-after-commit/before-notify.
- Only responsible active doctor can read/edit/finalize; patient, outsiders, receptionist/admin, forged/foreign room and reassigned historical room denied. Existing JWT/account dependencies tested. No live content in patient-accessible schemas.
- GET `since_version`, status/version transitions, locked edit/unlock, 409 conflicts, and stale inference vs doctor edit cannot overwrite current state in the supported single process.
- Migration applies through real Alembic on an isolated PostgreSQL schema, with exactly one new table, correct FK/index/model registration and no old-data mutation. No database quota or room lease is introduced.
- Frontend-originated finalize requires matching room-log closure/revocation before sealing; transient browser disconnect/active room stays nonfinal. Reload the full approved appointment/time scope; repeat finalize is idempotent, and late segments invalidate the final cursor. Tests explicitly demonstrate the later/overlapping-session contamination limit rather than assert room-isolated recovery.
- Assert medical-record rows, appointment status and dentAI outbox counts are unchanged by ingest, draft reads/edits and finalize.

Run new offline API/service tests, isolated PostgreSQL persistence/migration/permission tests when `ACCOUNT_LOCK_TEST_DATABASE_URL` is available, and relevant existing account/transcript, feature-access, attendance, LiveKit-event, medical-record-access, migration and outbox suites. Integration imports are currently impeded by the pre-existing Python merge conflict; report that explicitly if still present, without resolving out-of-scope files. Stop before S3.

### S3 — Doctor UI, hook and api-client

Create:

- `frontend/packages/api-client/src/liveScribeApi.ts` with request/response types and factory; export through `src/index.ts`.
- `frontend/apps/doctor-admin-app/src/hooks/useLiveScribe.ts`.
- `src/components/LiveScribeDraft.tsx`, `src/lib/liveScribeInsertion.ts`, and a pure snapshot-merge/highlight helper.
- Focused pure-function `tests/liveScribeInsertion.test.ts` and `tests/liveScribeSnapshot.test.ts` using the existing Node test runner.

Change doctor `src/pages/VideoCallPage.tsx` for the optional slot, explicit insertion handler and backend-capability orchestration. Add a doctor `package.json` test script if needed; no test-framework dependency/lockfile changes are planned. Reuse shared UI primitives; create a shared primitive only if an actual missing control requires one. No patient-app source/package/config changes, no build-time feature flag, and no flag-related Dockerfile/Compose changes.

There is currently no hook/component DOM runner in the inspected doctor project. Required automated frontend tests for v1 are pure-function tests of insertion and snapshot merge/highlight logic using the existing runner. Do not add Vitest, jsdom, or React Testing Library without asking the user. If DOM coverage is still useful after S3, propose exact compatible versions and the specific reason in the S3 report; leave that work pending approval. Component/hook runtime behavior otherwise receives the feasible manual/static verification stated in the report, without claiming unrun DOM tests.

Tests/done criteria:

- Off flag: one capability read returning false, no scribe markup/draft requests; existing summarize dialog/append/replace, diagnosis save and A4 behavior preserved.
- Six rows, exact banner/empty state, translated statuses, maximum three chips, keyboard collapse/edit/unlock, loading and error retry.
- AI updates/edits/finalization never write diagnosis textarea. Explicit insertion preserves existing text byte-for-byte; insert-all whitelist excludes symptoms/history/exam.
- Pure-function tests cover edit/empty-lock snapshot preservation, local dirty state merge policy, stale room/identity/version responses, highlight expiry after about two seconds, and no highlight restart for unchanged polls.
- Hook implementation isolates capability, poll cursor/cached unchanged response, room resolution after join, retained room on end/reconnect, finalize request on ended, retry/cleanup and late final updates. Verify feasible behavior without a new DOM runner and clearly record unverified hook/component coverage. Backend confirms closure before a final seal.
- Check panel layout at 352–416 px and page viewports 375/768/1280 px; no horizontal scroll or inaccessible controls.

Planned commands from `tele/frontend`: `pnpm --filter doctor-admin-app test:call`, `test:csv`, new `test:scribe`, `exec tsc -b`, `lint`, and `build` (the build already includes theme generation and TypeScript). Run affected shared-package checks if present/needed. Report actual counts, failures/skips and visual verification limits; stop before S4.

### S4 — Hardening, measurements and fake-data runbook

Extend core/service/API tests and add `backend/tests/test_live_scribe_e2e.py` and `docs/live-scribe-demo-runbook.md`. Add a repeatable fake-provider ASGI/DB integration harness or script under `backend/tests/` if required; no production fake-LLM endpoint. Add safe timing instrumentation in the new scribe service and corresponding optional response metadata. Modify S1–S3 files only where hardening reveals a concrete issue.

Tests/done criteria:

- Extended 429/provider exhaustion across multiple rooms and credentials, cancellation/shutdown, short timeouts, fair deferred wakeups and no loss of queued input within the accepted transcript scope.
- Restart mid-call: discard manager/engine objects, reload persisted snapshot/locks/session boundary/cursor, recover pending/new sources from the base transcript, and finalize once per cursor. Cover crash-after-commit/before-notify and explicitly document that process-local quota/cooldown history resets on restart.
- Fake-LLM E2E: internal ingest → unchanged base commit → best-effort scribe update → authorized poll → edit/lock/unlock → explicit conclusion insertion (pure frontend test) → explicit finalize after room-log closure. Assert no `medical_records`, appointment completion or webhook side effects; separately exercise existing explicit diagnose path to prove it still requires doctor action.
- Duplicate finalize, patient/doctor room-log closure, transient disconnect, late segment, later/overlapping room scope limits for the same appointment, failed handoff recovery and offline/permission cases. A `room_finished` receipt without room-log closure does not seal final. No background reconciler is added. Actual browser/WebRTC/audio E2E depends on existing LiveKit/worker readiness and is not claimed by an ASGI test.
- Measure segment commit → published draft version, with queue/debounce, quota wait, provider and persistence durations separated. In-process duration uses a monotonic clock; persisted UTC commit/source timing supports restart runs. Report sample count, configuration, median/p95, errors and excluded/ignored batches; no invented latency target or reuse of demo benchmarks. UI polling adds up to its interval and is reported separately.
- Runbook: default-off rollout with backend capability only, real Alembic migration command, single-process deployment restriction, appointment/time transcript scope and contamination limits, local Ollama config, fake identities/conversations, permissions, 429 and restart exercises, explicit finalize and manual review/insert/save workflow, disabling/rollback without deleting records, and limits below. Explicit external-Gemini disclosure and fake-data-only demonstration.

Run focused new suites and relevant regressions once after hardening; repeat frontend typecheck/lint/build if frontend files changed. Use the repository's documented `python -m unittest discover -s tests -v` for a broad backend check when imports/configuration permit it; separately run relevant pytest-only suites if the installed environment supports them. Use isolated test databases only, not the deployment database. Record missing services/skips as unverified coverage. Stop with the final slice report.

## 7. Assumptions, open questions and remaining risks

The following approved assumptions and explicit limits govern lean v1:

1. Keep the requested in-card placement; no alternative UI is proposed. “Chèn tất cả” inserts only diagnosis/plan/conclusion. Field editing has an explicit confirm action to avoid locking on incidental focus or incomplete typing.
2. One new draft table only. Base transcript commit remains exactly unchanged; all scribe handoff/storage/provider failures are isolated after that commit. No `commit=False`, savepoint, or new ingest storage precondition. Log handoff error categories only and recover from existing transcript storage on the next segment or finalize.
3. Exactly one backend process is assumed. In-memory quota/cooldown is shared by provider/credential within that process, does not survive restart, and cannot coordinate replicas or unrelated external clients. Ask before adding DB quota/leases/fencing or another common coordinator.
4. Backend capability is the only frontend feature flag. A disabled feature may make one capability request; it displays no block or draft polling. No Vite mirror or flag-related Dockerfile/Compose changes.
5. Recovery/finalize filters the appointment's segments by `created_at >= session_started_at` with no room column or upper boundary. Earlier segments may be omitted and later/overlapping sessions may be mixed. This is an explicit approved v1 limit, not exact session separation; derive the start boundary from a validated call log and do not fabricate unknown timestamps.
6. Current appointment responsibility plus the room's recorded doctor constrain access; a reassigned doctor cannot read a prior doctor's draft. Retention follows existing clinical-system operational policy for now; no new automated purge or patient-visible record is introduced. Production retention/deletion policy still needs owner review before real-data rollout.
7. Ollama availability/model context, installed interpreters/package managers, PostgreSQL test services, real Gemini compatibility, browser layout and actual latency are unverified. No new backend runtime dependency is planned. Frontend pure-function tests are required; adding DOM-test frameworks needs prior user approval with exact versions and reason proposed in the S3 report.
8. Do not touch either merge conflict. The user will resolve `livekit_client.py` and `livekit.yaml` before S2. S1's isolated package can be tested without importing video code. Pre-existing modified/untracked files will be preserved.
9. Missing worker final flush, dropped ingest HTTP, inaccurate STT timestamps, misrecognized text and late delivery limit input completeness. New code guarantees provenance against stored segment speaker labels, not verification of audio identity or clinical truth. Those reliability gaps remain out of scope.
10. A whole-session finalize may exceed an LLM context window on a long call. It must fail visibly while retaining the latest draft, rather than silently omit input or mark it final. Capacity/chunking can be scoped after real measurements.
11. The ordinary retry cap is one; 429 retains pending work and resumes when permitted. Repeated quota denials remain waiting/error without a busy loop or a falsely final result. Finalize and legacy summarize do not share state or invoke each other.
12. The frontend initiates finalize at call end; the backend verifies room-log closure/revocation before sealing. No background closure reconciler. Leaving the page before a finalize request or lacking persisted room closure may require a later explicit request.
13. LLM sources use short batch aliases mapped to segment IDs in code; no UUID/quote reproduction is required. Speaker/question guards remain mandatory, including case/diacritic/punctuation-normalized STT. Any future quote check is soft and cannot solely reject valid evidence.

Phase 0 and S1.x are complete. S2 backend is implemented and reported, with 371 unittest cases (237 passed, 134 skipped) and the same 15 pre-existing pytest failures. S3 has not started. The S2 report documents the added waiting-provider status, visible deferral ceiling, public snapshot/cursor contract, implementation refinements and remaining database verification limits.
