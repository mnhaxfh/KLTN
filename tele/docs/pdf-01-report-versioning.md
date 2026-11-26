# PDF-01: bind consultation PDFs to saved content

Initial verification on 2026-11-03; extended after review on 2026-11-05. Based on `dev` / `repo_moi/dev` at
`fa818e8c2da59f28e16bb06232eb1da3a913326d`, in an isolated worktree on
`feature/dong-bo-pdf-voi-ket-luan`. The original working tree's unrelated
9 modified tracked files and 21 untracked entries were left in place.

## Verified cause and contract

The previous conclusion update paths changed the medical record without
invalidating its attached PDF. The previous upload accepted a Blob without
identifying the content captured, and download served the stored attachment
without comparing it with the current content. A cached modal's `isSaved`
boolean could also outlive the content it represented. These are source-confirmed
causes, rather than a font problem or a demonstrated proxy cache problem.

The new contract is implemented in `app/services/medical_record_pdf.py:70`,
`app/repositories/medical_record_repository.py:66`,
`app/services/medical_record_service.py:101`, and `app/api/media.py:176`
(paths relative to `tele/backend`):

- The backend returns an authoritative `report_source` snapshot and opaque
  `version`. The SHA-256 input is canonical JSON containing the template ID,
  record/case/appointment binding, saved conclusion, AI inputs and protected
  presentation snapshot, patient and doctor details, appointment time/reason,
  and appointment assignment/schedule revision.
- A separate monotonic record revision prevents an A → B → A edit from accepting
  an upload captured before those edits. Both `DoctorService.diagnose`
  (`app/services/doctor_service.py:47`) and the medical-record PUT use the shared
  repository invalidation helper. The existing AI-history upsert also invalidates
  when its persisted report inputs actually change.
- A clinical edit and its PDF invalidation commit in the same database transaction
  as the existing outbox. A no-op save preserves the attachment. Prescription is
  deliberately excluded: this A4 template does not print it. Operational timestamps
  such as `updated_at` and `consultation_updated_at` are also excluded.
- Upload carries the version captured with the Blob. It validates before storage
  and again under appointment → record locks after storage. A changed source
  returns 409 and deletes only that request's newly uploaded object. It never
  relabels an old capture with a freshly fetched version.
- Download checks the version before storage, then refreshes/locks and rechecks
  the attachment reference, source and authorization after storage I/O. A changed
  or unverified source is refused. Responses retain `Cache-Control: private,
  no-store`; versioned URLs make the frontend's PDF selection content-specific.
- Validation and serialization do not rewrite stored clinical data. List source
  lookups are batched and temporary call-history access is checked again after
  the additional I/O (`app/services/medical_record_pdf.py:122`).

The A4 modal (`tele/frontend/apps/doctor-admin-app/src/components/ConsultationReportA4Modal.tsx:81`)
uses the authoritative snapshot for official export. Unsaved conclusions cannot
be attached. Null snapshot values do not fall back to unversioned preview values.
The captured DOM, version and identity are checked after font loading, before
upload, and after its response (`:152`). Empty AI/optional administrative fields
are hidden. The date and age use the consultation date in the Vietnam timezone,
instead of the day the browser happens to regenerate the report.

## States, compatibility and limits

`pdf_status` is `missing`, `ready`, `needs_regeneration`, or `legacy_unverified`
(`tele/backend/app/schemas/medical_record.py:38`). Non-ready responses hide the
attachment URL. Doctor and patient record pages show a missing/regeneration
message; the exporter shows generating and failed/retry states. Generating and
failed are local states for the initiating client, not a new background job or
a durable cross-client generation service.

Legacy PDFs have no proof of which conclusion they contain. Their database
references and storage objects are preserved, but they cannot be downloaded or
presented as current through this API until the responsible doctor regenerates
them. Reading a legacy record does not backfill a version or change its clinical
content. This intentionally affects every unversioned legacy PDF, including ones
whose content may happen to be correct. An older frontend's unversioned upload
gets 409; refresh the client before exporting. No automatic backfill is safe.

This is content binding for the existing client-generated report, not independent
server verification that arbitrary uploaded PDF bytes contain the claimed text.
An authorized malicious client could submit arbitrary bytes with a current token.
Image bytes changed externally under an identical reference without changing
persisted metadata cannot be detected by this fingerprint. Template changes must
bump the template ID. Already downloaded/printed files cannot be recalled.

Database and object storage do not share a transaction. Rejected uploads are
cleaned up; a process crash or uncertain commit/storage failure can leave an
unreferenced object. Generic commit errors deliberately do not blindly delete an
object that might already have become the committed attachment. There is no new
cleanup job. Replaced/invalidated stored objects are retained.

No session TTL, REQUIRED setting, sid/auth/revocation checks, medical-record
permissions, current-case selection, video tracks, schedule permissions, transcript
timestamps, proxy settings, or production resources are changed.

## Regression and verification results

Commit `0876d5f` contains the deterministic RED regression against the original
production code: 3 tests, 2 failures (both edit paths retained the old PDF),
1 passing no-op. The initial PDF-01 verification passed 123 tests with no skips; the expanded final results are below:

From `tele/backend`, with `ACCOUNT_LOCK_TEST_DATABASE_URL` and `DATABASE_URL`
pointing only to the disposable local PostgreSQL database:

```powershell
python -B -m unittest discover -s tests -p test_pdf_content_sync.py -v
python -B -m unittest discover -s tests -p test_medical_record_pdf.py -v
python -B -m unittest discover -s tests -p test_medical_record_access.py -v
python -B -m unittest discover -s tests -p test_call_history_access.py -v
```

Results respectively: 13/13, 11/11, 11/11, 17/17. Outbox was run from the repository
root with `python -B -m unittest discover -s tele/backend/tests -p test_webhook_outbox.py -v`:
31/31. PDF, access and outbox baseline suites already passed 11, 11 and 31 tests.
History was not run as a pre-change baseline. Existing PDF fixtures were supplied
valid synthetic versions rather than weakening their access assertions.

Coverage includes both update paths, repeated and ABA edits, no-op saves,
late uploads across storage I/O, download/edit races, storage failure, transaction
rollback, legacy reads without writes, stale AI inputs, authorization/reassignment,
call-history expiry and existing outbox concurrency/idempotency behavior.

From `tele/frontend`:

```powershell
node --test apps/doctor-admin-app/tests/callClinicalView.test.ts apps/doctor-admin-app/tests/finishConsultation.test.ts packages/api-client/tests/appointmentSync.test.ts
```

24/24 pass. From `tele/frontend/apps/doctor-admin-app`:

```powershell
node --test tests/consultationReportA4.browser.test.mjs tests/completeAndReturn.browser.test.mjs tests/callHistoryAccess.browser.test.mjs tests/pdfContentSync.browser.test.mjs
node --test tests/pdfContentSync.local.test.mjs
```

13/13 and 1/1 pass. From `tele/frontend/apps/patient-app`:

```powershell
node --test tests/resultPaper.browser.test.mjs
```

2/2 pass. The existing patient print test initially failed because a second
`page.evaluate` raced with logout navigation, destroying its execution context.
Its pre-change baseline was not measured. The test now releases the pending font
promise in the same context and observes print calls outside the navigated page;
all cancellation/duplicate-print assertions remain. No patient print production
flow was changed to obtain this result.

With installed dependencies, the exact final Windows commands in each app were:

```powershell
.\node_modules\.bin\tsc.CMD -b
.\node_modules\.bin\oxlint.CMD
.\node_modules\.bin\vite.CMD build
```

All pass for both apps. Theme build also passed earlier. The doctor build emits
the existing-style >500 kB chunk warning; no build error. The pnpm launcher later
could not verify/download its requested runtime in the restricted environment,
so the final checks used the already installed local binaries directly; no
dependency or lockfile change. No configured backend typecheck/lint runner is
available in this repository environment; backend validation used the executed
Python suites and migration checks. Unrelated full-repository suites and a
physical printer/OS print dialog were not exercised. Browser print-media/font
and print-handler tests did run.

The disposable database successfully upgraded from empty to Alembic head. A local
`alembic downgrade w1a2b3c4d5e6` / `alembic upgrade head` roundtrip preserved the
synthetic conclusion and stored PDF reference; the restored additive columns
correctly classified it as unverified. No other database was used.

## Reproduce the isolated HTTP/browser evidence

Use the opt-in `tele/backend/tests/pdf01_local_stack.py` harness only with its
guarded `localhost:55431/pdf01` database and `127.0.0.1:19010` MinIO. Supply synthetic
required configuration, keep `UNIFIED_SESSIONS_REQUIRED=true`, and set
`DENTAI_API_BASE_URL=http://127.0.0.1:18091`. Store `PDF01_CONFIG` only under ignored
`.production-smoke/pdf01/`. Run Alembic first, then from `tele/backend`:

```powershell
python -B -m uvicorn tests.pdf01_local_stack:app --host 127.0.0.1 --port 18091 --log-level warning
```

Run the doctor and patient Vite servers on 3181/3182 with
`VITE_API_BASE_URL=http://127.0.0.1:18091/api/v1`. Set `PLAYWRIGHT_MODULE` and
`BROWSER_EXECUTABLE` to installed Playwright/Chrome when they are not locally
resolvable. Set `PDF01_OUTPUT` to an ignored local evidence directory and run the
local browser command above. The harness uses real application auth checks,
routers, PostgreSQL and MinIO, with a synthetic identity upstream. Only call-media,
transcript and AI transport are mocked in the browser; medical-record, completion,
upload and download HTTP calls are real. It creates no workers or scheduled jobs.

The final run exported the old synthetic text, edited and completed the case,
observed 404 on the previous PDF URL and the patient's missing state, regenerated
the report, and downloaded it as doctor and patient. No-op saving retained the
version. Unauthenticated/foreign users received 401/403. Viewports 375/768/1280
passed with bundled Inter and no horizontal page overflow.

The image-based PDFs were rendered with Poppler at 150 dpi, inspected visually,
and read with Windows OCR. The original PDF contained `E2E KET LUAN HIEN TAI`;
the final PDF contained `KET LUAN KIEM THU` and excluded the old phrase. Doctor and
patient final bytes were identical, SHA-256
`383cc25b62b32fea8beed75386bceb21a01a9ae144aeae91effd88c2bb1b83ff`.
Evidence files, screenshots, credentials, tokens and operational logs stay ignored
and are not committed or uploaded with this report.

## Graphify and release/rollback notes

The installed Graphify skill/runtime was used first. An incremental refresh was
attempted in this isolated worktree using its supported procedure. The copied
seed graph contained unrelated WIP sources absent from clean `dev`; its export
shrink/semantic-node guard rejected the candidate (4,617 nodes versus 4,788 in the
seed). The guard was not forced, and the original graph was untouched. The
existing graph was supplementary; all affected relationships were checked against
source. Graph artifacts are not part of the change. AST extraction used no LLM;
host semantic-agent token usage was not available, so total Graphify token cost
cannot be reported reliably.

For a future authorized release, apply the additive migration before the backend,
then update both clients. Roll back client UI independently while retaining the
backend version guards and additive columns; older unversioned exporters will
receive 409. Do not roll the backend back to serving unverified PDFs as current.
Database downgrade drops verification metadata and requires re-export after a
re-upgrade; it is not the preferred production rollback. There was no deployment,
merge, production backfill, storage cleanup, or scheduled job in this task.


## AI booking policy and selected-image correction (review follow-up)

The final scope also prevents reusing an AI case while any linked appointment is
not cancelled. Pending, confirmed, rescheduled, completed and no-show all exclude
it. Cancellation releases an unexamined case; a clinical result remains used.
Case identity includes the patient, numeric case ID and every persisted opaque
image-reference pair. Opaque `case_ref` is per image in the current dentAI model,
so comparing just the first reference would miss other images in the same case.

`app/services/ai_case_context.py:38` supplies patient-scoped `booking_eligible`
flags for the existing list response and enforces the same policy in new-booking
transactions (`:86`). Existing patient User-row serialization prevents two new
requests from claiming the same case; the selected record remains locked. A
rejected attempt rolls back slot/request/appointment/outbox together. A successful
idempotent replay returns its original appointment before the eligibility guard.
No new schema migration, endpoint for booking, polling, or permission is needed.

The patient picker uses only `booking_eligible === true`; zero eligible cases
remove both picker and preview. Explicit unavailable SSO context requires a
visible, user-initiated detach. The dedicated 409 `ai_case_unavailable` response
refreshes cases and preserves the still-valid slot rather than falsely reporting
it as occupied. Existing appointment notifications and successful creation now
invalidate the existing `patient-medical-records` cache key.

Review also confirmed a separate defect: legacy reused bookings can have only
`appointment.sync_context`, while the new consultation record has no AI metadata.
The old source builder silently returned `aiRecord=null`. RED commit `9e61f90`
reproduces that loss and an unfinished-case booking accepted by the old policy.
Both tests fail on `d7957fd`, before the correction.

`app/services/medical_record_pdf.py:38` now resolves the exact selected image from
patient-owned, locally persisted AI history using the current appointment's
validated reference pair. It includes only that image/caption/detections in the
report snapshot and hashes the raw selected input plus appointment context. These
are persisted server inputs, not preview fallbacks. No source medical record is
rewritten or rebound. A missing, malformed, foreign or ambiguous mapping returns
`report_source.ready=false` with a visible synchronization error; upload and
download fail closed until synchronization resolves the source.

`app/api/media.py:148` proxies the selected image through authorization on the
current medical record, checks its image version, fetches through the existing
patient-scoped dentAI image client, then rechecks record access and report binding
after I/O. It never grants general access to the old doctor's record. Changes to
the selected AI input invalidate the report hash and image URL; stale requests
cannot turn their old Blob into a current attachment.

The source hash contract has expanded, so previously generated source tokens may
require re-export. The source reflects locally synchronized AI inputs: there is
no new automatic remote synchronization job or write-on-read of historical
records. External image-byte changes under unchanged references remain the limit
described above. The original PDF migration is still the only migration in this PR.

Final verification passes **200 relevant automated tests**, with no skips:

- Backend, repository-root command `python -B -m unittest discover -s tele/backend/tests -p <pattern> -v`:
  `test_pdf_content_sync.py` 14/14; `test_ai_case_context.py` 9/9;
  `test_selected_doctor_booking.py` 24/24; `test_webhook_outbox.py` 31/31;
  `test_medical_record_pdf.py` 11/11; `test_medical_record_access.py` 11/11;
  `test_call_history_access.py` 17/17; `test_booking_create_api.py` 12/12;
  `test_booking_schedule_races.py` 9/9. Total 138.
- Frontend, from `tele/frontend`:
  `node --test apps/doctor-admin-app/tests/callClinicalView.test.ts apps/doctor-admin-app/tests/finishConsultation.test.ts apps/patient-app/tests/bookingRequest.test.ts packages/api-client/tests/bookingApi.test.ts packages/api-client/tests/appointmentSync.test.ts`:
  41/41.
- Doctor browser, from its app directory:
  `node --test --test-concurrency=1 tests/consultationReportA4.browser.test.mjs tests/completeAndReturn.browser.test.mjs tests/callHistoryAccess.browser.test.mjs tests/pdfContentSync.browser.test.mjs`: 14/14.
- Patient browser, from its app directory:
  `node --test --test-concurrency=1 tests/bookingAiEligibility.browser.test.mjs tests/resultPaper.browser.test.mjs`: 6/6.
  The booking file also passed separately after adding 375/768/1280 assertions.
- Local HTTP E2E, from doctor app:
  `node --test --test-concurrency=1 tests/pdfContentSync.local.test.mjs`: 1/1,
  configured with `PDF01_WITH_AI=true` on the local harness and an ignored
  `PDF01_CONFIG`. Real medical-record, clinical-context, image proxy, upload and
  doctor/patient download HTTP; only call transport is mocked in the browser.
- Final `tsc.CMD -b`, `oxlint.CMD`, and `vite.CMD build` from each app's installed
  `node_modules/.bin`: pass for both apps. Doctor chunk-size warning remains.

Existing tests that deliberately allowed reuse were updated to assert rejection
under the new requirement. Their old-record preservation assertions remain. A
legacy pre-policy appointment is still seeded to test separate consultation
results without enabling new API reuse. Concurrent new bookings now assert exactly
one success and one 409. The actual cancellation service is tested through cancel,
released binding, eligibility recovery and successful rebooking.

Initial parallel browser runs were interrupted after local overload/dev-server
ECONNRESET; sequential runs above passed. The new dropdown test initially matched
a hidden native option/incorrect accessible name; its selector now targets the
visible PrimeReact control and still checks both eligible options and exclusion
of the used case. These harness/selector failures were not measured on the old
baseline and were not fixed by changing production UI to satisfy the tests.

The extended real E2E retains a previous doctor's result, seeds a legacy reused
appointment with a different selected image, exports, edits/completes, regenerates
and downloads as doctor and patient. The two final PDFs are byte-identical, SHA-256
`1e7532d0f66bdd7020c98f4d5956b0f060d4ace0ab471ffac321fad994c1478f`.
Poppler rendering and visual inspection confirm the selected synthetic image,
`AI SELECTED - SYNTHETIC`, and final conclusion; the other image's caption and old
conclusion are absent. Windows OCR also confirms the selected caption/final text
(with the usual capital-I/l ambiguity). Evidence remains ignored and uncommitted.

Unrelated full suites, physical printing, live LiveKit and domain/production
verification remain unrun. No backend static-check runner was added. Deploy and
merge remain separate actions; rollback must preserve the version guards.

The original worktree was not used for implementation or staging. At handoff it
still has 9 modified tracked files; untracked entries increased
from 21 at initial investigation to 22. The original graph SHA-256 remains
`df1982ab5b09189e45643303470d572e90b1da3d509d01853ac6a12f543e908c`.
