# Live scribe S1 report

Date: 2026-10-22 (Asia/Saigon). Status: S1 complete; stopped before S2.

## Delivered behavior

An isolated service-layer core provides Tele's six-field draft, English dental extraction instructions requesting Vietnamese output, per-generation source aliases, code-side provenance/role/question guards, suggestion deduplication, manual field locks/unlock, and computed field changes. It never imports the reference demo at runtime.

The engine debounces and merges input, permits one in-flight request per room, preserves pending input and the previous accepted draft after failures, enforces a minimum request interval, and retries ordinary eligible failures at most once. Process-wide rate reservations/cooldown are shared by provider/credential fingerprint. HTTP 429 preserves input and schedules a later attempt using Retry-After/RetryInfo or configured backoff; there is no immediate quota retry.

Manual edits made during inference win. Edit-then-unlock and unlock-during-finalization use field revisions/refresh generations so stale responses cannot overwrite edits or prematurely seal a final draft. Finalization is serialized and idempotent through the current input cursor, uses the entire supplied transcript, preserves locks, and remains nonfinal when quota or validation prevents success. Late input invalidates the final cursor.

Ollama is the default and consumes Tele's existing URL, model, thinking setting and deferred URL resolver. Gemini requires explicit external opt-in plus a configured key/model; no external fallback is provided. The disabled factory returns before reading provider configuration or creating clients. This factory is not wired to application startup or ingest in S1.

No ingest, transcript repository, summarize, diagnosis, database, video/token, patient-app, frontend, Docker/Compose, agent-worker, STT/VAD or reference files were changed. The two user-owned merge conflicts remain untouched. No dependency was added.

## Files changed

Created core files under `backend/app/services/live_scribe/`:

- `__init__.py`: side-effect-free package boundary.
- `config.py`: independent validated defaults for offline tests and provider scheduling.
- `factory.py`: explicit flag-gated provider construction.
- `schema.py`: six-field state, alias-only model response, evidence and versioned snapshots.
- `engine.py`: debounce, serialized queue, retry/deferral, locks, revisions and finalize.
- `grounding.py`: alias-to-segment-ID mapping and field source policy.
- `prompts.py`: dental instructions and alias-only transcript/current-state serialization.
- `suggestions.py`: normalized question/filler detection and duplicate filtering.
- `rate_limiter.py`: thread-safe process-wide request budget/cooldown.
- `llm/__init__.py`: provider package boundary.
- `llm/base.py`: provider protocol, safe error categories and retry-delay parsing.
- `llm/ollama.py`: single-attempt local-provider adapter.
- `llm/gemini.py`: explicit-opt-in external-provider adapter.

Created tests:

- `backend/tests/test_live_scribe_core.py`.
- `backend/tests/test_live_scribe_grounding.py`.
- `backend/tests/test_live_scribe_providers.py`.
- `backend/tests/test_live_scribe_rate_limiter.py`.

Updated existing files:

- `backend/app/core/config.py`: default-off flag and new scribe settings; existing settings/flows unchanged.
- `.env.example`: documented defaults, single-process restriction and external-transcript disclosure.
- `docs/live-scribe-integration-plan.md`: incorporated all approved lean-v1 changes and recorded S1 completion.

Created this report: `docs/live-scribe-s1-report.md`.

## Tests actually run

From `tele/backend`, using the existing project virtual environment:

```powershell
.\venv\Scripts\python.exe -m unittest tests.test_live_scribe_core tests.test_live_scribe_grounding tests.test_live_scribe_providers tests.test_live_scribe_rate_limiter -v
```

Final result: **82 tests passed, 0 failed, 0 skipped**, exit code 0; unittest reported **4.034 seconds**. Breakdown: 39 configuration/engine tests, 22 schema/grounding/suggestion tests, 13 adapter/retry-delay tests, and 8 limiter tests. All transcript data is fabricated. Providers use a fake LLM or `httpx.MockTransport`; no real LLM request was made.

Coverage includes doctor-question-only sequences with uppercase/unaccented/unpunctuated STT, wrong/unknown aliases and speaker roles, no UUID/quote model contract, strict schema failures, correction/clear behavior, meaningful short answers, suggestion duplication, debounce/input merging, slow inference, lock races, one repair retry, global quota/cooldown, 429 recovery, timeout cleanup, bounded input/output, full/idempotent finalize, late segments and safe exception logging. Two additional regressions verify that new input arriving during a final failed attempt gets a wakeup and that a slow status callback cannot expire a quota reservation before HTTP begins.

Earlier focused runs passed 22 domain tests and 21 adapter/limiter tests; an earlier combined run passed 76 tests before additional regression coverage. Those counts are superseded by the final 82-test result, not added to it.

Windows asyncio initially hung in the sandbox while initializing its local socket pair. The affected attempts were interrupted; successful async runs used the approved outside-sandbox test command. This did not involve a real provider connection. The final run emitted the repository's existing Pydantic class-based `Settings.Config` deprecation warning; the legacy configuration style was preserved.

`git diff --check -- tele/.env.example tele/backend/app/core/config.py` passed. A whole-working-tree diff check still reports the pre-existing conflict markers in `livekit_client.py`; no claim of a clean repository-wide check is made.

No database migration, backend API integration suite, full repository regression run, frontend check/build, live video call, real-provider smoke test, or clinical-quality evaluation was performed. S1 deliberately stays independent of those integrations; the existing merge conflicts still impede affected backend imports until the user resolves them before S2.

## Assumptions and remaining risks

- V1 supports one backend process. In-memory quota/cooldown resets on restart and cannot coordinate other replicas or unrelated clients sharing the same external key. No DB lease/fencing/quota was added.
- `ket_luan` currently requires doctor-assertion sources, like diagnosis/plan; it cannot invent a clinical conclusion from patient-only statements. Manual edits have explicit doctor-edit provenance and can be empty/locked without fabricated transcript evidence.
- Alias/role checks establish eligible provenance, not semantic entailment or clinical correctness. Vietnamese question detection is conservative; ambiguous assertions may be omitted and unusual questions may need further independent evaluation. No quote matching is required, so uppercase/unpunctuated STT is not rejected merely for surface differences.
- The S1 caller supplies the segment set. S2 must implement the approved one-table, appointment/time scope (`created_at >= session_started_at`), including its documented later/overlapping-session contamination limit. No exact room-isolated recovery is claimed.
- The caller must confirm room-log closure before invoking a sealing finalize. That authorization, database persistence/recovery, best-effort post-commit handoff and frontend finalize request belong to S2/S3 and are not implemented here.
- Real Ollama/Gemini model/schema compatibility, clinical extraction quality, production latency and long-call capacity remain unverified. Oversized input fails visibly and preserves prior state rather than silently truncating the transcript.
- Engines own their timers/work; the future session manager must close engines and then close their shared provider. No startup construction or automatic final-save path exists in S1.

Next step requires approval to start S2. No S2 code has been implemented.
