# S1.8 — smoke recovery and count-only token diagnostics

Date: 2026-10-23 (Asia/Saigon). Harness/diagnostics only. No real provider request was made. No app code, engine behavior, prompt, schema, validation, grounding, fixture, dependency, database, ingest or frontend change was made in this slice.

## Files changed

- `backend/scripts/live_scribe_smoke.py`: CLI options, per-fixture failure gate, completion reporting, wait/latency separation, per-attempt token accounting and batch no-op aggregation.
- `backend/scripts/live_scribe_diagnostics.py`: allowlisted numeric usage metadata capture in the existing smoke-only HTTP response hook.
- `backend/scripts/live_scribe_evaluation.py`: pure diagnostic no-op counter over operations already verified as applied.
- `backend/tests/test_live_scribe_s18.py`: 22 offline tests using fake responses/MockTransport and the unchanged core engine/adapter.
- This report. Existing S1.x/S2 and unrelated working-tree changes were preserved.

SHA-256 checks before/after matched for all 16 protected core/adapter Python files and fixture files. In particular, no thinking setting was added to Gemini requests and no ordinary retry, provider fallback, quota rule or source guard was changed.

## CLI and stopping rules

- `--tolerate-failures N`: default **0**, stop on the first failed request. With a positive value, the first N transient request failures in a fixture may recover through the engine; failure N+1 marks the fixture incomplete. Successful attempts do not reset that fixture's failure count.
- `--max-run-minutes`: default **25**, per fixture, including calls, backoff, quota/interval waiting, question-phase draining and finalize. The old explicit `--max-runtime-sec` remains a seconds override for existing commands.
- `--request-timeout-sec`: optional positive, finite override for this run. Validated copies reach both engine and adapter/HTTP timeout; environment and core defaults remain unchanged. The actual value is recorded at summary top level and in `config`.

The harness makes no retry call, clears no cooldown, and does not flush deferred timers in its wait loop. It allows the existing engine to retry/defer work. The provider wrapper's gate blocks a second HTTP request after a non-tolerated failure, including an ordinary immediate retry. Gate refusals are not counted as HTTP attempts.

HTTP **429 always stops immediately**, irrespective of tolerance. Fatal/non-transient failures also stop; tolerance does not permit invalid output, authorization failure or an unrelated transport failure. With positive tolerance, comparison mode can continue to the next fixture after a transient-budget/deadline/core-retry stop, with a fresh fixture failure count and the same process limiter/cooldown. A 429 stops remaining comparison rows. Default-zero comparison retains stop-after-first-failure behavior.

The existing single ordinary retry remains authoritative: two successive request timeouts can exhaust it even if N is large. The core's S2 count/duration deferral ceiling also remains authoritative; a capped run is reported incomplete rather than resumed by the harness. A bare independent `CancelledError` ends the core worker; the harness reports `core_cancelled_no_retry` and does not invent recovery. Cancellation caused by the engine request deadline can use the engine's ordinary retry.

## Summary measurements

Every fixture reports `http_attempts`, `completed`, `run_error`, the used timeout/tolerance/deadline, pending/processed counts and the previous final-draft diagnostics.

`transient_failure_counts` has three categories:

- `503`: a captured HTTP 503.
- `timeout`: the adapter's safe timeout code, a `TimeoutError`, or cancellation occurring at the engine's configured request deadline.
- `other`: 500/502/504, provider-unavailable errors without a captured 503, or an independent request cancellation.

Cancellation during harness deadline/shutdown is marked `harness_cancelled` on the attempt and excluded from transient-failure counts. For engine deadline cancellation, categorization uses elapsed time versus the configured request timeout; the underlying exception remains recorded as cancellation. It does not inspect exception messages.

`backoff_wait_seconds` measures actual monotonic time in published provider/quota/minimum-interval waiting states; overlapping updates count once and planned delays are not summed. The wait measurement freezes before shutdown.

Provider latency measures the actual adapter await only, excluding diagnostic parsing/auditing and all engine waits. Completed-batch latency sums those attempt durations for each drained batch, including failed attempts. Batches that need no provider call contribute zero. Median/p95 use actual samples, with nearest-rank p95; empty sample sets return null. These batch values are intentionally different from earlier wall-clock batch latency, which included waits.

The HTTP response hook copies only present nonnegative integer `usageMetadata` values with these exact names:

- `promptTokenCount`
- `candidatesTokenCount`
- `thoughtsTokenCount`
- `totalTokenCount`

Booleans, floats, strings, negatives and extra keys are discarded. Missing values are unknown and excluded from percentile samples, rather than assumed zero. Usage remains tied to the individual adapter attempt, including an invalid/failed response if metadata was provided. `output_tokens` summarizes `candidatesTokenCount`; `thinking_tokens` summarizes `thoughtsTokenCount`, each with sample count and median/p95. No text, thought signatures, messages, headers or API keys enter usage records. Existing fake-data `--capture-raw` schema-error diagnostics remain a separate explicit opt-in; they are disabled by default and were not enabled in these runs.

`no_op_operations_by_batch` reports exact-text identical replacements and adjacent same-field remove/identical-add pairs from operations verified against the resulting snapshot. A remove/add pair counts as one diagnostic no-op, alongside individual identical replacements. Pairs cannot span responses or fields; rejected proposals and unapplied operations do not count. Question-only batches appear with zero counts. This metric changes neither operations nor draft text and makes no semantic-quality judgment.

## Gemini thinking parameter check

The configured comparison target from S1.x is `gemini-3.1-flash-lite`; S1.8 did not query model availability or call `generateContent`. Official documentation checked on 2026-10-23 confirms that the stable model supports thinking. Its GenerateContent control is `generationConfig.thinkingConfig.thinkingLevel`, supporting minimal (default), low, medium and high. Minimal is not a guarantee of fully disabled thinking. Google directs Gemini 3 clients to use thinking level rather than the older Gemini 2.5 `thinkingBudget` control. No thinking parameter was enabled, disabled or changed here. [Model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite), [GenerateContent thinking guide](https://ai.google.dev/gemini-api/docs/generate-content/thinking).

The four captured token counters follow the official [GenerateContent UsageMetadata reference](https://ai.google.dev/api/generate-content#UsageMetadata). Candidate/output and thoughts are distinct counters; counts are not inferred from response text or from the total.

## Actual offline verification

Focused command:

```powershell
.\venv\Scripts\python.exe -m unittest tests.test_live_scribe_s18 tests.test_live_scribe_smoke tests.test_live_scribe_s17 -v
```

Initial focused result: **39 passed, 0 failures/errors** in **3.672 seconds**. Four further edge cases were then added: timeout gate before the immediate retry, core deferral ceiling, deadline during backoff, and per-batch applied-only no-op accounting.

Final full command:

```powershell
.\venv\Scripts\python.exe -m unittest discover -s tests -v
```

Final result: **393 tests, 259 passed, 134 skipped, 0 failures/errors**, **11.182 seconds**. All **22 new S1.8 tests passed**. Full discovery was also green in an earlier development run (393 tests, 134 skips, 12.288 seconds). The runner used the same synthetic required settings and already bundled IANA timezone directory as the S2 normalized runner; no dependency was installed. Existing opt-in PostgreSQL/LiveKit integration skips remain.

Coverage includes two 503s then success; transport and engine-deadline timeout then success; exceeding N; default stop; 429 stop; 500/502/504 classification; non-transient 403; ordinary retry exhaustion; bare cancellation; deadline during a request and during backoff; core ceiling; reset of the fixture budget in comparison mode; request-local timeout; wait measurement; strict numeric usage allowlisting/privacy; unchanged thinking request body; missing token samples; exact/applied/batch-local no-op counts; and CLI validation.

`scripts/live_scribe_smoke.py --help`, `compileall` for the three scripts/new tests, and `git diff --check` passed. No real smoke replay was executed, and the separate known-failing schedule/video pytest suites were not rerun in this harness-only slice.

## Remaining limits

Real-provider recovery, usage availability and latency remain unverified in S1.8. The harness cannot extend the ordinary retry cap, reset the core ceiling or recover independently cancelled core work. Percentiles of small samples are descriptive, and no-op text equality is not a semantic correctness metric. No clinical quality is claimed. S1.8 is complete and stopped; no further S2/S3 work was undertaken.
