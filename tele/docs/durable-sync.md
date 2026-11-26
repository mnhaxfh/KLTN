# Đồng bộ lịch hẹn và kết quả tư vấn

## Cơ chế

Tele là nguồn chính. Tạo/sửa lịch, chẩn đoán, sửa đơn thuốc và cập nhật PDF của
hồ sơ đã chẩn đoán ghi `webhook_outbox` trong cùng transaction với dữ liệu.
Worker riêng gửi HTTP sau commit. Không có đường gửi bằng `asyncio.create_task`.

Mỗi lịch có một sequence tăng dưới khóa hàng. Worker chỉ gửi sự kiện đầu chưa
hoàn tất của mỗi lịch, dùng `SKIP LOCKED`, lease và token để chống ACK từ worker
cũ. Mất ACK thì gửi lại cùng ID/body, với timestamp header và HMAC mới.

dentAI lưu hash body, sequence và receipt trong transaction cùng bản sao và
thông báo. Cùng ID khác body trả 409. Receipt cũ chưa có hash giữ ACK tương thích;
event cũ không có sequence không được ghi đè bản sao đã nhận sequence mới.
Không suy đoán tài khoản theo email. Tài khoản Tele thuần được ghi
`not_applicable`. Khóa/mở tài khoản vẫn dùng cơ chế bảo mật hiện có.

Snapshot chỉ dùng reference ca/ảnh đã lưu rõ trong nguồn và kiểm tra quyền
bệnh nhân ở dentAI. Không claim booking ticket mới cho dữ liệu lịch sử.
Yêu cầu đặt lịch gửi reference của ảnh được chọn; Tele xác nhận reference
thuộc medical record của bệnh nhân trước khi ghi vào lịch/outbox.
Ngữ cảnh không xác định được báo `historical_context_requires_reference` để
xử lý thủ công; không tự chọn ca theo ngày, tên hoặc ticket gần nhất.

PDF chỉ đồng bộ report ID/version, không đưa object key hoặc URL tải trực tiếp
ra dentAI. File vẫn tải qua API Tele có xác thực. PDF chưa có chẩn đoán không
được coi là kết quả tư vấn hoàn tất. `completed_at` được giữ khi sửa kết quả.

## Cấu hình và triển khai

1. Backup hai PostgreSQL; thử migration trên bản sao trước.
2. Cập nhật receiver dentAI trước, chạy migration `telemedicine.0005`.
3. Token service tại dentAI cần bổ sung scope `sync.read` vào danh sách đang
   có (giữ các scope SSO/tài khoản/ảnh). Không đổi giá trị token/HMAC.
4. Cập nhật Tele, chạy Alembic `j8f9a0b1c2d3`, rồi chạy backend và
   `webhook-worker` bằng cùng bản image. Dừng producer cũ trước khi nhận ghi.
5. Worker cần `DATABASE_URL`, `DENTAI_API_BASE_URL`, service token và webhook
   secret từ env. Kiểm tra worker có cùng tuyến mạng tới dentAI như backend;
   override production cần tag image/extra_hosts phù hợp. Không mở port worker.
6. Kiểm tra stats và dry-run, review danh sách trước khi enqueue backfill.

Compose có restart, log giới hạn 10 MiB × 3 và heartbeat healthcheck.
`WEBHOOK_HTTP_TIMEOUT_SECONDS` phải nhỏ hơn `WEBHOOK_LEASE_SECONDS`; mặc định
10s/60s. Poll 2s, batch 20. Worker claim từng sự kiện ngay trước khi gửi để
lease không hết trong lúc chờ các request trước. Có thể chạy nhiều replica.

Retry mạng/timeout/5xx/429 không giới hạn số lần; có backoff và jitter, tôn
trọng Retry-After tối đa 900s. 400/401/403/404/409 và HTTP bất thường thành
`blocked`; giữ dữ liệu để sửa. HTTP 200 chỉ được ACK khi received=true,
duplicate là boolean và event_id khớp.

## Các lệnh vận hành (chạy trong thư mục tele)

```sh
docker compose exec webhook-worker python -m app.services.webhook_reconcile stats
docker compose logs --tail=100 -f webhook-worker

# Dry-run mặc định, không sửa dữ liệu/cursor.
docker compose exec webhook-worker python -m app.services.webhook_reconcile reconcile --name backfill --batch 50

# Sau khi review, áp dụng mỗi lô; cursor lưu trong PostgreSQL, chạy tiếp để resume.
docker compose exec webhook-worker python -m app.services.webhook_reconcile reconcile --name backfill --batch 50 --apply

# Sau khi sửa secret/quyền/identity hoặc dependency tại receiver.
docker compose exec webhook-worker python -m app.services.webhook_reconcile retry evt_EXACT_ID

# Phục hồi projection thiếu/lệch khiến lịch bị blocked (404/409).
docker compose exec webhook-worker python -m app.services.webhook_reconcile repair APPOINTMENT_UUID
```

`repair` chỉ nhận lịch có các sự kiện chờ đều blocked. Tạo snapshot nguồn mới,
không thay ID/body cũ. Chỉ sau ACK snapshot mới đánh dấu sự kiện blocked trước
đó là `superseded`; giữ chúng để audit. Không tự vượt qua sự kiện đang gửi.
Nếu vẫn 401/403 hoặc thiếu identity/quyền ca, cần sửa nguyên nhân rồi retry.
ACK stale của repair không được coi là sửa thành công, kể cả ACK duplicate;
giữ lịch sử blocked và báo `repair_source_stale`. Đối soát báo
`remote_version_ahead` khi bản nguồn khôi phục có sequence thấp hơn receiver;
phải xác định phiên bản đúng trước, không tự tăng counter để ghi đè dữ liệu mới.

Đối soát tự động mặc định **tắt**. Bật `WEBHOOK_RECONCILE_ENABLED=true` sau khi
review dry-run; mỗi giờ xử lý một lô và lưu cursor `scheduled`. Cuối lượt cursor
quay về đầu để bắt thay đổi/new ID. Lịch có backlog không tạo thêm snapshot.
Endpoint manifest yêu cầu service Bearer + `sync.read` + UUID X-Request-ID,
tối đa 100 ID, chỉ trả metadata/hash; có whitelist HTTP nội bộ chính xác.

### ID tư vấn bị dùng cho hai lịch hẹn

Một kết quả tư vấn giữ ID và liên kết với lịch ban đầu. Đặt lịch tiếp theo
được dùng lại reference ảnh AI của bệnh nhân; không chuyển kết quả bác sĩ,
đơn thuốc hay PDF của lịch cũ. Hồ sơ AI chưa gắn lịch và chưa có kết quả/PDF
có thể gắn lần đầu. Tele khóa hồ sơ khi đặt lịch để hai request đồng thời
không cùng nhận liên kết đó. Mỗi lượt tư vấn tiếp theo tạo kết quả riêng.

Receiver trả HTTP 409 với `code=consultation_id_conflict` nếu ID tư vấn thuộc
lịch khác. Worker giữ sự kiện `blocked` với mã này, không retry như lỗi 500.
Việc kiểm tra và ghi được bảo vệ cả khi hai lịch gửi đồng thời.

Đối với dữ liệu đã lỗi trước bản sửa, **deploy không tự thay liên kết**:

1. Backup cả hai DB và lưu bản riêng của hai lịch, hồ sơ nguồn, receipt và
   outbox. Giữ hash/raw body; file backup chứa dữ liệu y tế không đưa lên Git.
2. Xác minh lịch cũ/mới, bệnh nhân, bác sĩ, thời gian và nội dung bằng lịch sử
   đã gửi thành công. Không dùng việc trùng bệnh nhân/bác sĩ để suy ra hai kết
   quả là một; không xóa consultation tại dentAI để hết lỗi unique.
3. Nếu hồ sơ Tele đã bị chuyển sang lịch mới và ghi đè, phục hồi kết quả cũ
   vào ID/lịch cũ từ nội dung đã đối soát. Lưu kết quả mới bằng UUID khác trên
   lịch mới. Thực hiện trong transaction có khóa hàng và kiểm tra trạng thái
   nguồn/hash còn khớp bản đã review; dừng nếu dữ liệu đã đổi.
4. Kiểm tra riêng quyền sở hữu và nội dung PDF. Không gán PDF của lịch mới
   cho lịch cũ; nếu không có bản lịch sử đúng thì cần tạo lại/xác minh file.
5. Sau khi sửa nguồn, dùng `repair APPOINTMENT_UUID` cho lịch mới có backlog
   đều blocked. Snapshot mới mang UUID mới; giữ nguyên body/ID sự kiện lỗi.
6. Xác nhận ACK, kết quả của cả hai lịch và tải PDF có đăng nhập. Nếu vẫn
   blocked, tiếp tục đối soát; không gọi `retry` liên tục hoặc sửa body cũ.

Triển khai receiver dentAI trước, rồi Tele backend và webhook-worker cùng
image để sự kiện lỗi chuyển sang blocked rõ ràng. Bản sửa này không thêm
migration; vẫn giữ các migration đồng bộ đã triển khai trước đó.

## Retention và bảo mật

Outbox chứa dữ liệu y tế: chỉ backend/worker và người vận hành DB được truy
cập. Không expose bảng, raw body, JWT hoặc URL ticket trong stats/log. Giữ
DEBUG=false để không in SQL parameters. Log chỉ ID/status/error code.

Không có tự động xóa outbox. Chỉ dọn `delivered` sau ít nhất 90 ngày khi đã
thống nhất thời gian lưu receipt receiver (receiver hiện không tự xóa receipt):

```sh
docker compose exec webhook-worker python -m app.services.webhook_reconcile purge-delivered --days 90
```

Pending/processing/blocked/not_applicable/superseded không bị lệnh này xóa.
Backup DB có cùng yêu cầu bảo vệ dữ liệu y tế. Theo dõi pending, blocked,
oldest_at, attempts, heartbeat và unresolved trong checkpoint; cảnh báo qua hệ
thống giám sát hiện có khi blocked tăng/heartbeat mất/backlog kéo dài.

## Rollback

Dừng webhook-worker trước. Giữ bảng outbox, sequence và receiver hỗ trợ giao
thức mới. Không downgrade migration khi còn dữ liệu chưa gửi, không quay về
producer cũ rồi tiếp tục ghi. Nếu rollback backend phải tạm dừng thao tác ghi
lịch/kết quả; triển khai lại producer bền vững rồi resume worker.

## Kiểm thử

Chạy toàn bộ Django tests và `python -m unittest discover -s tests` trong
Tele backend, với PostgreSQL/LiveKit kiểm thử riêng. Đặt
`ACCOUNT_LOCK_TEST_DATABASE_URL` để các test DB không bị skip.
Các bộ `test_webhook_outbox.py`, `test_durable_sync.py` kiểm tra transaction,
hai worker, crash/lease, ACK mất, HMAC mới/body cũ, thứ tự, chống rollback,
metadata manifest, backfill cursor và repair. Không dùng DB production.

Test HTTP thực tế `test_live_sync.py` cần cùng interpreter có dependencies hai
backend. Đặt `SYNC_TEST_TELE_DATABASE_URL` trỏ tới PostgreSQL kiểm thử riêng và
các biến test của Tele trước khi chạy Django suite. Test mở HTTP server tạm,
gửi từ tiến trình con rồi kết thúc tiến trình đó trước ACK, xác nhận reclaim
lease/duplicate và đối soát kết quả cuối. Không dùng URL/database production.
