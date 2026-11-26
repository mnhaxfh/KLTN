# S2 pre-change backend baseline

Recorded on 2026-10-22 (Asia/Saigon), before S2 source changes. Working-tree HEAD: `0b803d2`. The merge-marker check found no unmerged paths. Existing S1.x and unrelated working-tree edits were retained. No real LLM was called.

## Documented unittest suite

Command: `venv\Scripts\python.exe -m unittest discover -s tests -v`, from `tele/backend`.

- Initial inherited environment: **189 tests**, **146 passed**, **15 errors**, **28 skipped**, 5.989 seconds. Fourteen import errors were missing required application settings; one runtime error was unavailable IANA timezone data on Windows.
- With synthetic required settings: **327 tests**, **193 passed**, **1 failure**, **1 error**, **132 skipped**, 8.458 seconds.
- With the same synthetic settings and `PYTHONTZPATH` pointing to the already bundled `tzdata/zoneinfo` directory: **327 tests**, **194 passed**, **1 failure**, **132 skipped**, 7.222 seconds. No dependency or source file was changed to normalize the environment.

The normalized pre-existing failure is:

- `test_account_migrations.AccountMigrationGraphTests.test_pdf_and_account_security_have_one_head`: expected stale head `j8f9a0b1c2d3`; actual pre-S2 head is `o3e4f5a6b7c8`. The approved plan explicitly permits updating this expectation when S2 adds its new migration head. This existing mismatch is not caused by S2.

The configured environment's timezone error, resolved solely through the runner environment, was:

- `test_system_audit.AuditAccessTests.test_admin_can_read_without_tele_admin_profile_and_invalid_filters_rejected`: `ZoneInfoNotFoundError` for `Asia/Ho_Chi_Minh` because this venv has no installed `tzdata` package/system timezone directory.

The initial missing-settings import errors affected: `test_account_migrations`, `test_account_state`, `test_appointment_attendance`, `test_appointment_metadata`, `test_doctor_directory`, `test_doctor_workdays`, `test_feature_access`, `test_livekit_events`, `test_medical_record_access`, `test_medical_record_pdf`, `test_notifications`, `test_patient_cancel_appointment`, `test_private_media`, and `test_schedule_access`. They are test-runner configuration errors, not S2 regressions.

Normalization uses synthetic values for required settings, `LIVE_SCRIBE_ENABLED=false`, `SCRIBE_ALLOW_EXTERNAL_LLM=false`, and a synthetic PostgreSQL URL on an unused local port. Real deployment credentials are not used. The timezone path is `C:/Users/ADMIN/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/Lib/site-packages/tzdata/zoneinfo`. Isolated PostgreSQL/LiveKit integration variables were absent, accounting for the relevant skips. Docker CLI exists, but the Docker Linux daemon was unavailable; no image was downloaded or container changed.

## Existing pytest-only suites

Command:

```powershell
.\venv\Scripts\python.exe -m pytest tests/test_schedule_slots_bug.py tests/test_schedule_slots_preservation.py tests/test_video_join_bug_condition.py tests/test_video_join_cors_bug.py tests/test_video_join_cors_preservation.py tests/test_video_join_preservation.py -q --tb=short
```

Pre-change result: **15 failed, 30 passed**, 21 warnings, 13.10 seconds. These suites load the existing dotenv configuration themselves. Their existing ASGI audit middleware attempted database logging; no real LLM call occurred. Do not copy raw logs containing application context into versioned evidence.

Exact failed node IDs:

1. `tests/test_schedule_slots_bug.py::test_receptionist_without_doctor_id_returns_400`
2. `tests/test_video_join_bug_condition.py::TestEnsureRoomConnectionError::test_connection_error_raises_503`
3. `tests/test_video_join_bug_condition.py::TestEnsureRoomHangs::test_hanging_ensure_room_raises_503_within_timeout`
4. `tests/test_video_join_bug_condition.py::TestGenerateTokenTTL::test_token_ttl_is_at_least_10_minutes`
5. `tests/test_video_join_bug_condition.py::TestEnsureRoomGenericException::test_grpc_error_raises_503`
6. `tests/test_video_join_cors_bug.py::test_unhandled_exception_response_carries_cors_header`
7. `tests/test_video_join_preservation.py::TestHappyPathPreservation::test_join_returns_room_name_livekit_url_token_for_doctor`
8. `tests/test_video_join_preservation.py::TestHappyPathPreservation::test_join_returns_room_name_livekit_url_token_for_patient`
9. `tests/test_video_join_preservation.py::TestHappyPathPreservation::test_join_does_not_raise_on_successful_ensure_room`
10. `tests/test_video_join_preservation.py::TestReJoinOngoingRoomPreservation::test_rejoin_returns_existing_room_name`
11. `tests/test_video_join_preservation.py::TestReJoinOngoingRoomPreservation::test_rejoin_returns_valid_token_for_existing_room`
12. `tests/test_video_join_preservation.py::TestReJoinOngoingRoomPreservation::test_room_expired_ongoing_creates_new_room`
13. `tests/test_video_join_preservation.py::TestTokenFieldsPreservation::test_token_is_non_empty_string`
14. `tests/test_video_join_preservation.py::TestTokenFieldsPreservation::test_token_has_jwt_structure`
15. `tests/test_video_join_preservation.py::TestTokenFieldsPreservation::test_token_identity_encodes_role_and_user_id`

Observed failures concern schedule endpoint behavior/database availability, expected LiveKit error translation/timeouts, a ten-minute token expectation against the two-minute implementation, CORS on an unhandled error, and mock video-session/attendance assumptions. Their messages sometimes describe older implementations; the test result and inspected current code are authoritative. Video/token/CORS/schedule repairs are outside S2.

Baseline collection is complete. S2 implementation may begin; compare post-change results against these recorded failures and preserve them separately from new feature checks.
