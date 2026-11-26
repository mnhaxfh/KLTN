# Live scribe — Bước 1: adapter dự phòng OpenAI-compatible

Hoàn thành ngày 29/10/2026 (Asia/Saigon). Phạm vi chỉ gồm adapter, cấu hình và test mock. Không gọi API LLM thật, không đổi `tele/.env`, không rebuild/restart dịch vụ.

## Hành vi

- `OpenAICompatibleLLM` dùng HTTPX có sẵn và Chat Completions; không thêm dependency.
- `create_provider()` tiếp tục chọn Gemini/Ollama theo `SCRIBE_LLM_PROVIDER`. Nó không đọc/chọn provider dự phòng, kể cả khi đã cấu hình và bật cờ fallback.
- `create_fallback_provider()` là constructor riêng, chỉ dùng khi được gọi rõ ràng; trả `None` nếu live scribe hoặc fallback đang tắt. Chưa được nối vào luồng runtime. Cần Bước 2 để tự động chuyển provider.
- Adapter giữ interface `model`, `limiter_key`, `complete_json(system, user, json_schema) -> str`, `aclose()`.
- `FALLBACK_RESPONSE_FORMAT=auto` gửi JSON schema nghiêm ngặt trước. Chỉ lỗi HTTP 400/422 với `param` thuộc response format và `code` thuộc nhóm unsupported được phép đổi sang JSON mode ở attempt kế tiếp do engine quản lý. Không có HTTP retry ẩn bên trong adapter. Với dịch vụ không trả mã capability rõ ràng, có thể cấu hình `json_object` trực tiếp. Lỗi schema cấu hình, auth hoặc tham số reasoning không bị dùng làm lý do downgrade.
- Cả hai chế độ trả nguyên output vào `parse_update` và `ground_update` hiện có. Không thay prompt, wire schema, cơ chế salvage, guard role/source, khóa mục hay thao tác replace/remove.
- Riêng adapter mới: 429, 503 và HTTP/total timeout đi vào `waiting_provider`; giữ draft/segment chờ. Tôn trọng Retry-After hiện có. Gemini/Ollama giữ nguyên mapping và backoff; chưa đổi trần 120s trong bước này.
- Key nằm trong Authorization header và `SecretStr` của settings, không nằm trong URL. Không theo redirect, không log body lỗi hoặc reasoning. Limiter fingerprint theo endpoint/key, không theo model.

## Cấu hình

Các biến đã thêm vào `tele/.env.example`; không tự kích hoạt trong môi trường thật:

```dotenv
LLM_FALLBACK_ENABLED=false
LLM_FALLBACK_PROVIDER=
FALLBACK_BASE_URL=
FALLBACK_API_KEY=
FALLBACK_MODEL=
FALLBACK_RESPONSE_FORMAT=auto
FALLBACK_REASONING_EFFORT=low
```

Groq dùng `LLM_FALLBACK_PROVIDER=groq`, `FALLBACK_BASE_URL=https://api.groq.com/openai/v1`, `FALLBACK_MODEL=openai/gpt-oss-120b`. OpenAI dùng `LLM_FALLBACK_PROVIDER=openai`, `FALLBACK_BASE_URL=https://api.openai.com/v1`, `FALLBACK_MODEL=gpt-6-luna`. Key phải được cung cấp riêng và `SCRIBE_ALLOW_EXTERNAL_LLM=true` là điều kiện bắt buộc để tạo client ngoài hệ thống.

`FALLBACK_REASONING_EFFORT=low` dùng cho hai model đích; có thể đặt `none` nếu model hỗ trợ hoặc để trống để bỏ tham số. Groq dùng `reasoning_format=hidden`. Timeout dùng `SCRIBE_REQUEST_TIMEOUT_SEC`, không đổi giá trị hiện tại của Gemini. `FALLBACK_RESPONSE_FORMAT` nhận `auto`, `json_schema`, `json_object`.

## File thuộc tác vụ

- Thêm `backend/app/services/live_scribe/llm/openai_compatible.py`.
- Sửa `backend/app/services/live_scribe/llm/base.py`, `llm/__init__.py`, `factory.py`.
- Sửa `backend/app/services/live_scribe/engine.py`: nhánh total timeout chỉ cho adapter có `defer_timeouts=True`.
- Sửa `backend/app/core/config.py` và `.env.example`, giữ các thay đổi có sẵn của người dùng.
- Thêm `backend/tests/test_live_scribe_openai_compatible.py` và báo cáo này.

Không sửa migration, frontend, ingest, fixture F1/F2, prompt, validation hoặc grounding.

## Kiểm chứng

Runner: Python của `backend/venv`. Cấu hình bắt buộc dùng giá trị tổng hợp, LLM/external/fallback tắt, timezone dùng thư mục tzdata đã có trong bundled runtime. Không dùng key/dữ liệu bệnh nhân thật. Sandbox Windows chặn socketpair nội bộ của event loop; các test async chạy ngoài sandbox sau khi xác định stack bị treo ở `_fallback_socketpair`, không sửa code để né lỗi môi trường.

- `python -m unittest tests.test_live_scribe_openai_compatible -v`: **20 passed**, 0 failure/error (0,938s).
- `python -m unittest discover -s tests -q`: **732 tests, 375 passed, 357 skipped**, 0 failure/error (14,492s). Đây là số discovery thực tế trong checkout hiện tại, không dùng lại số 237/411 từ báo cáo cũ.
- Sáu suite pytest schedule/video đã biết: **15 failed, 30 passed**, 23 warnings (7,25s); các lỗi vẫn thuộc nhóm nền schedule/video/token/CORS ngoài phạm vi adapter. Không sửa các test hoặc chức năng đó.
- `compileall` cho adapter và module test: pass. Không có Ruff/Mypy trong venv, không cài thêm công cụ.

20 test mới kiểm HTTP payload hai provider, JSON mode, negotiation không có retry ẩn, lỗi không được downgrade, Retry-After, timeout HTTP/deadline, auth/redirect, log/traceback không chứa key hoặc input, cấu hình env, cờ mặc định tắt, primary vẫn Gemini, guard role/source và replace, giữ draft/backlog khi output sai.

## Chưa thực hiện

- Chưa có circuit breaker, health probe, failover tự động, giới hạn backoff live 30s hoặc trạng thái provider trong API (Bước 2/4).
- Chưa chạy F1/F2 với Groq/OpenAI, chưa đo latency/token/chi phí thực tế hay chấm golden answers (Bước 3). Không có bảng so sánh mới để công bố.
- Chưa commit hoặc thay đổi deployment.

## Tài liệu API đã đối chiếu

- https://developers.openai.com/api/docs/guides/structured-outputs
- https://developers.openai.com/api/docs/models/gpt-6-luna
- https://console.groq.com/docs/structured-outputs
- https://console.groq.com/docs/reasoning
