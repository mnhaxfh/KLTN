# Live scribe — failover, replay và trạng thái API

Ngày 29/10/2026, Asia/Saigon. Hoàn thành Bước 2–4 sau adapter ở Bước 1. Gemini `gemini-3.1-flash-lite` vẫn là chính; Groq `openai/gpt-oss-120b` chỉ là dự phòng. Không sửa frontend, migration, ingest, prompt, wire schema, fixture, checklist hoặc guard.

## Cấu hình và hành vi đã triển khai

Đã kiểm tra `.env` bằng các giá trị không bí mật và cờ có/không có key: live scribe, external LLM và fallback đều bật; provider chính là Gemini, dự phòng Groq. Không in key, không thay key hoặc model trong `.env`.

- `LLM_FALLBACK_ENABLED` mặc định vẫn **false**. Khi tắt, factory trả adapter chính cũ; mapping lỗi/backoff và batching cũ được giữ nguyên.
- Khi bật: đếm lỗi **503/timeout liên tiếp** của chính. Mặc định sau **2** lỗi mở circuit; HTTP attempt kế tiếp dùng fallback, không chờ cooldown của chính. Schema sai và 429 không mở circuit.
- Cooldown/limiter được tính cho **provider thực sự thực hiện attempt**, tránh gán cooldown của Gemini sang Groq khi circuit vừa đổi. Mỗi attempt bind một client; một room khác đổi circuit không làm đổi client giữa chừng.
- Backoff có jitter hiện có; `LLM_FALLBACK_BACKOFF_MAX_SEC=30` áp dụng khi fallback bật. `Retry-After` dài hơn vẫn được tôn trọng cho đúng provider, kể cả probe chính. Đây là ngoại lệ có chủ đích đối với trần 30 giây.
- Circuit mở: probe chính mỗi **60 giây**, timeout probe **10 giây**. Probe gửi duy nhất `Reply OK.` với giới hạn output nhỏ, không nhận tham số transcript/draft. Hai thành công liên tiếp mới quay lại chính; lỗi probe reset chuỗi thành công.
- Một controller dùng chung trong manager/process; chỉ có một probe đang chạy. Đóng manager sẽ hủy probe. Health state không bền qua restart và không phối hợp nhiều backend process; yêu cầu một process của hệ thống hiện tại được giữ nguyên.
- Nếu cả hai lỗi: vẫn `waiting_provider`, giữ draft, cursor và segment. Chuyển route/phục hồi đánh thức các room đang chờ, kể cả room đã chạm giới hạn deferral, không cần segment mới hoặc một lượt polling để bắt đầu xử lý.
- Backlog live khi bật failover dùng `SCRIBE_BATCH_SIZE=4`: 10 segment được xử lý theo prefix 4/8/10. Context của các request sau có thể lặp lại nguồn cũ để grounding; **cursor xử lý không lặp hoặc bỏ segment**. Finalize vẫn thực hiện lượt rà soát toàn session như trước.
- Log attempt có provider, mã lỗi an toàn, thời gian, circuit và loại transcript/probe; không có transcript, raw error body hoặc key.

Các biến mới bên cạnh cấu hình Bước 1:

```dotenv
LLM_FALLBACK_FAILURE_THRESHOLD=2
LLM_FALLBACK_PROBE_INTERVAL_SEC=60
LLM_FALLBACK_PROBE_SUCCESSES=2
LLM_FALLBACK_PROBE_TIMEOUT_SEC=10
LLM_FALLBACK_BACKOFF_MAX_SEC=30
SCRIBE_BATCH_SIZE=4
```

## Trạng thái API cho S3

GET bản nháp vẫn doctor-only, cùng endpoint và cấu trúc cũ. Thêm:

- `provider_active`: ví dụ `gemini`, `groq`.
- `provider_status`: `ok`, `degraded`, `failover`, `waiting`.
- `provider_reason`: `null` hoặc `provider_overloaded`, `provider_timeout`, `provider_quota`, `provider_error`.
- `pending_count`: trường số đoạn chờ đã có, tiếp tục cập nhật đúng cursor.

Metadata được thêm vào snapshot JSON hiện có, không cần migration. Đổi trạng thái provider làm tăng version; polling dùng `since_version` nhận snapshot mới thay vì bị trả `unchanged` sai. Khi version không thay đổi, envelope `{"version":...,"unchanged":true}` vẫn giữ nguyên. `model` hiện có tiếp tục là model chính; dùng `provider_active` để hiển thị nguồn đang phục vụ.

S3 có thể hiển thị `provider_reason=provider_overloaded` cùng `provider_status=failover` thành “Dịch vụ AI đang quá tải, đang chuyển sang dự phòng”. Chưa sửa frontend trong tác vụ này.

## Replay thật và cách so sánh

Đúng hai fixture cũ: F1 36 lượt, F2 32 lượt. Giữ **batch 4 / timeout 20s / tolerate-failures 6**. Không sửa prompt, schema hay golden/checklist. Mỗi provider chạy độc lập; eval Gemini không được phép tự failover để che lỗi.

Lần Groq đầu tiên, dùng nhịp cũ 4 giây, dừng vì **429 tại 22/36** của F1; không chấm bản nháp dở. Sau đó chạy lại riêng eval với **minimum interval 30 giây**, RPM budget 10 như cũ, để tránh quota token/phút của tài khoản. Không đổi nhịp production trong `.env`. Vì pacing khác baseline, bảng latency dưới đây chỉ đo **HTTP attempts**, không bao gồm thời gian giãn nhịp, backoff hoặc chờ quota; không dùng bảng để kết luận wall time cuộc gọi nhanh hơn.

Đơn giá và tỷ giá lấy từ **env của process eval**, không hardcode trong hàm tính. Giá paid dùng để quy đổi, không phải hóa đơn/free-tier thực trả:

- Gemini: input $0,25 / output $1,50 / cached input $0,025 cho một triệu token.
- Groq: input $0,15 / output $0,60 / cached input $0,075 cho một triệu token.
- `LLM_COST_USD_TO_VND=27000` là tỷ giá dự toán.
- Gemini lấy input/output/thinking từ `usageMetadata`; Groq lấy `usage`. Reasoning chỉ được tính **một lần** trong billed output. Metadata thiếu được đánh dấu unknown, không gán 0.

| Provider / nguồn | Fixture | Turn hoàn tất | Checklist | Schema lỗi | 429 / 503 | HTTP median / p95 | Input / billed output token | Giá quy đổi |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Gemini — baseline S1.8 đã lưu | F1 | 36/36 | 6/6 | 0 | 0 / 0 | 2,549s / 10,117s | 17.369 / 2.884 | ~234đ |
| Gemini — baseline S1.8 đã lưu | F2 | 32/32 | 6/6 lịch sử | 0 | 0 / 1 | 2,849s / 5,063s | 14.720 / 2.598 đã biết | Không đủ usage toàn lượt |
| Groq — lần hiện tại, paced | F1 | 36/36 | **6/6** | **0** | **0 / 0** | **2,096s / 3,130s** | **20.916 / 4.033** | **~148đ** |
| Groq — lần hiện tại, paced | F2 | 32/32 | **5/6** | **0** | **0 / 0** | **2,583s / 3,434s** | **18.101 / 4.119** | **~133đ** |
| Gemini — lần hiện tại bị ảnh hưởng | F1 | 0/36 | **Không chấm** | Không có output | 0 / 5 | 2,370s / 4,880s, request lỗi | Unknown | Unknown |
| Gemini — lần hiện tại bị ảnh hưởng | F2 | 0/32 | **Không chấm** | Không có output | 0 / 4 | 1,443s / 2,214s, request lỗi | Unknown | Unknown |

Baseline là dữ liệu lịch sử, không phải benchmark cùng thời điểm. F2 baseline có một 503 đã phục hồi và một attempt không có usage, nên không suy diễn tổng giá. Hai lần Gemini hiện tại được giới hạn tổng run 2 phút/fixture sau khi đã xác nhận lỗi dịch vụ; tolerance vẫn là 6, nhưng deadline đến trước khi hết ngân sách lỗi. Các checklist diagnostic của draft rỗng không được dùng làm điểm chất lượng. Cần chạy lại Gemini khi dịch vụ ổn để có so sánh cùng thời điểm.

Giá ~148đ/~133đ là cho hai fixture này và các token thực tế đã đo, **không phải cam kết mọi cuộc gọi 20 phút đều có giá đó**. Cuộc gọi dài và tần suất cập nhật lớn hơn sẽ có tổng input khác.

## Kiểm tay nội dung so với fixture/golden

Golden hiện có là `expected_facts` gồm 6 kiểm tra substring, không phải một full clinical note được bác sĩ duyệt. Không sửa golden để nâng điểm.

- **Tiếng Việt:** output Groq nhìn chung tiếng Việt. F2 có lỗi đáng ghi nhận: viết **“Mày sưng nhẹ”** trong khi fixture nói **“má ... hơi sưng”**. Không coi JSON đúng là nội dung đúng.
- **Vị trí / số răng:** F1 chuyển hàm dưới bên phải → bên trái bằng một `replace` đã được audit và xác nhận vào snapshot, source `S8`; vị trí cũ không còn trong draft cuối. F2 giữ hàm trên bên phải. Hai fixture không có số răng FDI cụ thể, nên **chưa đánh giá được độ đúng của số răng**.
- **Thuốc:** F1 giữ paracetamol 500 mg, một viên lúc 21 giờ tối qua, và phản ứng mề đay với amoxicillin. F2 giữ ibuprofen **200 mg**, một viên sau bữa sáng; không giữ 400 mg cũ. F2 sửa liều đã nằm trong cùng batch nên không bắt buộc phải có một replace liều; yêu cầu replace vị trí F1 đã đạt.
- **Phủ định:** F1 giữ “không sốt”; F2 giữ không chảy máu, không sốt/rét run, không khó nuốt/khó thở. F1 Groq bỏ sót “không khó thở” và thông tin khó ngủ. Cả Groq và baseline Gemini có diễn đạt rộng “không có bệnh nền” vượt quá lời bệnh nhân chỉ phủ định từng được chẩn đoán đái tháo đường; đây là gap nội dung, guard nguồn/role hiện tại chưa ngăn được suy diễn này.
- **F2 checklist 5/6:** không khớp literal **“nướu hơi đỏ”** vì output là **“Nướu quanh vùng nhổ hơi đỏ”**. Về nghĩa, nhận xét đỏ nướu có mặt và đúng nguồn bác sĩ. Điểm tự động vẫn giữ 5/6, không đổi thành 6/6.
- **Chi tiết thêm / thiếu:** F2 Groq thêm **“khi chạm vào”** dù fixture chỉ nói cảm giác căng nhẹ; thiếu mục nhận định sơ bộ. F1 Groq để trống kết luận và bỏ hướng dẫn đánh giá khẩn cấp ở cuối; F2 cũng chưa giữ hướng dẫn khẩn cấp. Baseline Gemini đầy đủ hơn ở những đoạn này.
- **Guard:** có 2 đề xuất F2 dùng phát biểu bệnh nhân làm khám lâm sàng bị guard `wrong_speaker_role` chặn; các câu phủ định được đưa lại đúng nhóm triệu chứng ở lượt sau. Không nới guard để tăng số mục.
- **Doctor-only stretch:** F1 lượt 17–22 và F2 lượt 13–16: **0 call, draft không đổi**, pending trước/sau đều 0, đo sau khi đã drain phần trước.

Kết quả đủ để dùng Groq như dự phòng có kiểm tra, không có bằng chứng để thay Gemini làm chính hoặc kết luận chất lượng tương đương.

## Test mock và hồi quy

- 18 test mới trong `test_live_scribe_failover.py`; cùng 20 test Bước 1 kiểm adapter.
- Mock 7 phản hồi 503: chính chỉ thực sự bị gọi 2 lần, attempt thứ 3 đi Groq; 5 phản hồi lỗi còn lại của mock chính không bị tiêu thụ. Backlog 10 đoạn xử lý đủ qua 3 batch, đúng thứ tự, duplicate input không làm tăng cursor.
- Kiểm cap/jitter, Retry-After >30s, 2 probe thành công cách nhau 60s, probe lỗi reset chuỗi, total timeout, cả hai cùng lỗi, draft cũ được đưa vào prompt, attempt đang chạy không đổi client, doctor-only không gọi, log an toàn và hủy probe.
- Kiểm phục hồi tự đánh thức backlog đã chạm deferral limit mà không cần input/poll mới; chuyển circuit ở room khác bỏ cooldown chính của room đang chờ.
- Kiểm API status tăng version, giữ envelope unchanged, persistence JSON không migration; regression quyền doctor-only vẫn pass.
- Toàn bộ unittest backend: **750 tests: 393 passed, 357 skipped, 0 failure/error**, 27,920s. Không tiếp tục dùng số lượng 237/411 từ báo cáo cũ.
- Sáu suite pytest nền: **15 failed, 30 passed**, 23 warnings, 7,10s; vẫn các lỗi schedule/video/token/CORS đã biết, không phát sinh lỗi mới trong các suite đó.
- `compileall` và `git diff --check`: pass.
- Chạy **38 test adapter/failover** thêm trên **đúng image Python 3.12 vừa build**, `--network none`, mount test/script read-only: **38 passed**, 0 failure/error (0,490s).

## Kiểm tra thật và áp dụng local

Một lượt tích hợp thật dùng bốn turn giả lập đầu F1, không DB/dữ liệu bệnh nhân: **Gemini lỗi 2 lần → Groq, processed 4, pending 0, circuit open, 14,065s**. Không phải một request gọi Groq trực tiếp bỏ qua controller.

Đã kiểm tra LiveKit trước cập nhật: **0 room, 0 người tham gia**. Build/recreate **riêng backend** bằng override:

```powershell
docker compose -f tele/docker-compose.yml -f tele/backend/scripts/smoke-output/fallback-s2-deploy.override.yml up -d --build --no-deps backend
```

Override chạy Uvicorn trực tiếp, không chạy `entrypoint.sh`/Alembic. Không restart LiveKit, agent, DB, webhook worker hoặc frontend. Không thay dependency manifest; build dùng requirements hiện có của người dùng.

Sau cập nhật: backend running, restart count 0, HTTP `/` **200**, startup complete; settings nạp `FailoverLLM`, chính Gemini, dự phòng Groq, ngưỡng 2, probe 60s, cap 30s, batch 4. OpenAPI có đủ `provider_active`, `provider_status`, `provider_reason`, `pending_count`. Cấu hình active chưa chuyển trước khi có lỗi; Gemini vẫn là lựa chọn đầu tiên.

## File thuộc Bước 2–4

- Thêm `backend/app/services/live_scribe/llm/failover.py`.
- Sửa `backend/app/services/live_scribe/{factory.py,engine.py,schema.py}`, `llm/{gemini.py,ollama.py}`, `backend/app/services/live_scribe_service.py`, `backend/app/core/config.py`, `.env.example`.
- Sửa `backend/scripts/live_scribe_smoke.py`, `live_scribe_diagnostics.py`; thêm `live_scribe_costs.py`.
- Thêm `backend/tests/test_live_scribe_failover.py`; cập nhật test factory trong `test_live_scribe_openai_compatible.py` để kiểm mặc định tắt sau khi Bước 2 được nối vào runtime.
- Báo cáo này và evidence giả lập local trong `backend/scripts/smoke-output/`. Không stage/commit evidence, `.env`, key hoặc các thay đổi có sẵn của người dùng.

## Evidence và giới hạn còn lại

- `backend/scripts/smoke-output/fallback-s2-groq/`: lần Groq đầu chạm 429.
- `backend/scripts/smoke-output/fallback-s2-groq-paced/`: hai replay hoàn chỉnh, gồm attempts, usage, draft và audit operations.
- `backend/scripts/smoke-output/fallback-s2-gemini-current/`: hai run Gemini bị 503; không tính điểm chất lượng.
- `backend/scripts/smoke-output/fallback-s2-comparison.json`: số liệu gộp; điểm run bị ảnh hưởng là null.
- `backend/scripts/smoke-output/s1.8-gemini/`: baseline Gemini lịch sử, giữ nguyên.

Chưa chạy lại Gemini ở trạng thái khỏe vì dịch vụ vẫn 503. OpenAI/GPT-6 Luna chỉ được kiểm mock ở Bước 1; lần này provider thật là Groq. Các gap nội dung nêu trên chưa được sửa bằng prompt/guard vì yêu cầu giữ hành vi và mốc so sánh. Frontend hiển thị trạng thái provider để lại cho S3 như yêu cầu. Chưa commit.

Giá đã đối chiếu ngày chạy: [Groq GPT-OSS 120B](https://console.groq.com/docs/model/openai/gpt-oss-120b), [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing).
