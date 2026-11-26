# PDF-02: thống nhất phiếu A4 và tự lưu PDF

Triển khai ngày 10/11/2026 trên `codex/pdf-a4-thong-nhat`, từ
`2887cfd5659c0ef3857edd5dec08345ac4d1aeef`, trong managed worktree riêng.

## Nội dung và luồng lưu

- `ConsultationReportDocument` và `ConsultationReportView` trong `@app/ui` là mẫu
  chung cho cuộc gọi, lịch khám bác sĩ/bệnh nhân, trang bệnh án và PDF lịch sử.
  Component giấy chỉ nhận dữ liệu và ảnh; container của ứng dụng tải/lưu hồ sơ.
- Phiếu chính thức chỉ dùng `report_source.snapshot`. Kết luận, ngày tư vấn,
  thông tin bác sĩ/bệnh nhân, lý do khám, ảnh/kết quả AI và đơn thuốc/lời dặn đều
  lấy từ nguồn này. Nhóm không có dữ liệu được ẩn. Nháp kết luận được ghi rõ chưa
  lưu và không thể in/upload thành phiếu chính thức. Nếu chưa có nguồn backend,
  nháp không tự chọn ảnh từ danh sách ảnh frontend.
- Snapshot thêm `prescription` tùy chọn; thay đổi lời dặn tham gia fingerprint và
  invalidation. Template đổi thành `consultation-a4-v2`. Không cần migration DB.
  PDF template cũ giữ nguyên trong kho nhưng cần bác sĩ phụ trách tạo lại, không
  backfill hay xuất hàng loạt khi triển khai.
- Ảnh chính thức đi qua nguồn `case_ref`/`image_ref` hiện có. Nguồn thiếu/trùng
  chặn xuất; ảnh tải/giải mã lỗi cũng chặn in và upload, có thao tác tải lại.
  Lịch khám hai phía chọn bệnh án đúng bác sĩ phụ trách, bỏ qua bản ghi AI-only.
- Sau khi lưu kết luận thành công trong cuộc gọi, lưu chẩn đoán từ hồ sơ bệnh
  nhân hoặc sửa bệnh án, `ensureConsultationPdf` đọc lại nguồn, kiểm tra quyền,
  chờ font/ảnh, xuất và upload kèm đúng phiên bản. File hợp lệ được giữ lại.
- Kết thúc phòng vẫn dùng handler cũ. Lưu PDF và kết thúc phòng chạy độc lập,
  chờ cả hai kết thúc trước khi về lịch. Lỗi PDF không rollback kết luận hoặc
  chặn kết thúc phòng; lỗi kết thúc giữ màn hình cho thử riêng bước kết thúc.
  Retry PDF không gọi diagnose, hoàn tất lịch hẹn hay gửi lại thông báo kết quả.
- Kiểm tra lại phiên/tài khoản, ca và nguồn trước/sau các bước bất đồng bộ.
  Sau lỗi/timeout upload, đọc lại trạng thái trước khi quyết định thất bại.
  PDF xem ở mọi nơi dùng endpoint có xác thực và `source_version`; iframe chỉ
  nhận Blob URL, không gắn token vào URL.
- Bộ xuất giữ kích thước vật lý A4, phân trang đoạn dài, giữ tỷ lệ ảnh và đánh số
  trang. PDF dùng PNG để giữ chữ có dấu; giới hạn upload 10 MiB hiện có vẫn áp dụng.

## Kiểm chứng

- 64 kiểm thử backend trong `test_medical_record_pdf`, `test_pdf_content_sync`,
  `test_ai_case_context`, `test_medical_record_access`, `test_call_history_access`
  đã đạt trên PostgreSQL riêng. Có kiểm tra Rx đổi/không đổi, đúng ảnh thứ hai,
  tham chiếu legacy, nguồn thiếu/trùng, quyền và xung đột phiên bản.
- Kiểm thử browser kiểm tra cùng snapshot ở các điểm mở; ảnh/lời dặn, dữ liệu
  tùy chọn rỗng, nháp, font đóng gói tiếng Việt, in, lỗi upload/retry, timeout đã
  commit, phản hồi muộn và thay đổi danh tính. Kiểm tra viewport 375/768/1280.
  Lượt gộp cuối đạt 21/21 ca bác sĩ; bổ sung ca biên tiêu đề sát cuối trang đã
  tái hiện lỗi, sửa và đạt cùng ca xuất PDF dài. Hai ca browser bệnh nhân đạt.
  Các ca nguồn rỗng và nguồn có AI được chạy lại sau khi lọc detection rỗng.
  Một số lượt mock ban đầu timeout ở bước join; log Chromium có
  `NotFoundError: Requested device not found` khi khởi tạo media giả. Cả hai
  suite liên quan đạt khi chạy riêng và trong lượt gộp cuối; không sửa media
  sản phẩm để xử lý hiện tượng của môi trường kiểm thử này.
- Kiểm thử HTTP + browser thật với DB/MinIO riêng: xác nhận kết luận tự lưu PDF;
  năm điểm mở hiển thị Blob có cùng SHA-256; bác sĩ/bệnh nhân tải cùng bytes;
  người ngoài nhận 403; chọn đúng ảnh thứ hai từ ca nhiều ảnh; bệnh án cũ không
  bị sửa. Sửa riêng lời dặn tạo PDF phiên bản mới, URL phiên bản cũ nhận 409,
  tổng số POST diagnose vẫn là một.
- Đã render và xem từng trang PDF dài ba trang, cùng PDF thật trước/sau sửa lời
  dặn. Ảnh, chữ tiếng Việt, đoạn nối trang và phần cuối đầy đủ, không kéo méo.
  Tiêu đề được chuyển sang trang sau nếu không còn chỗ cho dòng đầu của đoạn dài.
- Typecheck, lint, build cả hai app và lint các component chung được chạy.
  Build bác sĩ còn cảnh báo kích thước bundle hiện có; không thêm dependency.

## Bổ sung sau review P2 (10/11/2026)

- Chuỗi không có khoảng trắng được chia theo ký tự ngay cả khi trang có tiêu đề
  hoặc các khối trước đó; giữ đủ nội dung và không kéo nhỏ chữ.
- Mỗi lượt PDF có deadline 90 giây, bao phủ tải nguồn, thư viện, font/ảnh, chụp,
  upload và đối soát. Các GET nguồn có timeout 15 giây; upload có timeout 30 giây.
  Hết deadline hủy request, dọn DOM xuất và giải phóng job để thử lại. Phản hồi
  muộn không tiếp tục upload hoặc ghi trạng thái thành công.
- Làm mới cache sau PDF chạy nền để request refetch chậm không giữ luồng hoàn tất.
  Upload lỗi/timeout vẫn đối soát trạng thái trước khi báo thất bại; retry luôn
  đọc lại nguồn hiện tại và không lưu lại kết luận/kết thúc phòng.
- Đạt 14 ca browser trong nhóm hoàn tất ca, đồng bộ PDF và hồi quy reviewer.
  Bốn ca hồi quy mới kiểm tra chuỗi liền dài, treo GET đầu, treo upload và treo
  GET đối soát; sau hết hạn vẫn về lịch và thử lại PDF thành công. Test chỉ tăng
  tốc timer deadline PDF; không thay timer lưu kết luận hoặc kết thúc phòng.
  Typecheck, lint và build hai app đã đạt sau bản sửa.

## Chạy lại tích hợp cục bộ

Chỉ dùng dữ liệu giả, không chạy với DB/kho object thật. Harness có guard bắt
buộc loopback và đúng cổng/database bên dưới; không đọc `.env` dự án. Không
restart stack của chat khác. Các tên container này chỉ dành cho PDF-02:

```powershell
docker run -d --name dentai-pdf02-db -p 127.0.0.1:55441:5432 -e POSTGRES_DB=pdf02 -e POSTGRES_USER=pdf02 -e POSTGRES_PASSWORD=pdf02-test-only postgres:16-alpine
docker run -d --name dentai-pdf02-minio -p 127.0.0.1:19020:9000 -e MINIO_ROOT_USER=pdf02test -e MINIO_ROOT_PASSWORD=pdf02-test-only-secret minio/minio server /data
```

Sau khi hai dịch vụ sẵn sàng, từ `tele/backend` dùng Python môi trường backend:

```powershell
python -m tests.pdf02_local
```

Harness lắng nghe `127.0.0.1:18191`, tạo actor/ca/ảnh giả và ghi cấu hình có
credential vào `.production-smoke/pdf02/config.json` đã được gitignore. Không
in, chia sẻ hoặc commit file cấu hình này.

Trong hai terminal frontend, từ từng thư mục app, chạy cổng 3181 cho bác sĩ và
3182 cho bệnh nhân. Dùng lệnh sinh theme chính thức trước khi chạy Vite trực tiếp:

```powershell
$env:VITE_API_BASE_URL='http://127.0.0.1:18191/api/v1'
$env:VITE_UNIFIED_SESSIONS_ENABLED='false'
pnpm --filter @app/ui run theme:build
# Doctor; đổi --port thành 3182 khi chạy trong patient-app.
pnpm exec vite --host 127.0.0.1 --port 3181 --strictPort
```

Từ `doctor-admin-app`, cấu hình đường dẫn tuyệt đối đến file config/output và
Playwright/Chromium có sẵn trên máy nếu chúng không nằm trên module/PATH mặc định:

```powershell
$env:PDF02_CONFIG='<repo>/.production-smoke/pdf02/config.json'
$env:PDF02_OUTPUT='<repo>/.production-smoke/pdf02/real'
# Tùy máy: PLAYWRIGHT_MODULE và BROWSER_EXECUTABLE.
node --test tests/unifiedReport.local.test.mjs
```

Nhóm browser mock dùng `CALL_SCREEN_URL=http://127.0.0.1:3181`:
`consultationReportA4`, `pdfContentSync`, `callHistoryAccess`, `completeAndReturn`,
`unifiedReport` (`*.browser.test.mjs`). Bên bệnh nhân chạy
`tests/resultPaper.browser.test.mjs` với `PATIENT_URL=http://127.0.0.1:3182`.

## PDF đã lưu, phục hồi và tương thích mẫu cũ

- Danh sách bệnh án xác định phiên bản từ DB. Khi tạo phiếu, client dùng
  `GET /medical-records/{id}?verify_pdf=true` để kiểm tra object hiện tại trước khi
  tái sử dụng PDF. Chỉ object mất hoặc rỗng được trả về trạng thái `missing`
  qua lượt xác minh. Lỗi kho tạm thời trả 503.
- Khi tải tệp, mã `pdf_object_missing` cho phép bác sĩ phụ trách tạo lại PDF
  từ nguồn hiện tại. Bệnh nhân vẫn đọc được kết luận và lời dặn sau khi xác
  minh lại quyền. Tạo lại PDF giữ nguyên trạng thái ca và kết luận.
- Phiếu khớp chính xác phiên bản v1 được đọc qua endpoint có xác thực, với
  nhãn mẫu cũ. Lời dặn mới nhất lấy từ bệnh án. Tạo v2 cần xác minh nguồn
  hiện tại. Các phiếu không xác minh được phiên bản tiếp tục hiện kết luận
  đã lưu và có thể được bác sĩ tạo lại.
- Sau khi lấy khóa ghi bệnh án, upload thứ hai kiểm tra lại tệp của cùng
  phiên bản. Nếu tệp đã có, trả về tham chiếu đã lưu và dọn object vừa tải
  của lượt này. Chỉ lượt thực sự gắn tệp phát sự kiện snapshot.

## Giới hạn và phạm vi chưa kiểm chứng

- Chưa deploy/merge vào stack đang sử dụng; không kiểm tra file của bệnh nhân
  thật hay dữ liệu MinIO hiện hữu. Các file/ảnh QA chỉ nằm trong thư mục ignored.
- Kiểm thử HTTP dùng router/auth/DB/MinIO thật, upstream định danh/ảnh giả có
  kiểm tra session REQUIRED. Frontend chạy chế độ Bearer cục bộ; chưa chạy lại
  toàn bộ luồng SSO cookie trên domain triển khai hoặc gọi WebRTC hai máy thật.
- Đóng tab có thể dừng xuất. Khi mở lại, trạng thái backend thiếu/cũ cho phép bác
  sĩ thử lại. Không có queue/dịch vụ nền mới.
- Giữ giới hạn fingerprint hiện có: thay bytes object bên ngoài mà không đổi
  tham chiếu/metadata không phát hiện được. Backend ràng buộc phiên bản/quyền,
  không đọc nội dung lâm sàng bên trong PDF do client tải lên.
