# Màn hình cuộc gọi bác sĩ

Route: `/call/:appointmentId`, trong `frontend/apps/doctor-admin-app`.
Quy tắc trình bày: `frontend/DESIGN.md` mục 6c và `frontend/UI_FOUNDATION.md`.

## Component và nguồn dữ liệu

- `VideoCallPage.tsx` / `DoctorCall` ghép màn hình. `useVideoCall` giữ ref/stream,
  `CallStage` chỉ trình bày và đổi vị trí CSS. Chế độ đọc trên mobile là state UI
  chủ động; PiP và bottom sheet không thay cây DOM video.
- `PatientAdminCard` đọc query `patientDetail` hiện có (`/doctor/patient/:id`).
  Lý do khám lấy từ appointment; ghi chú tiền sử dùng nguyên `medical_history`.
- `AiInsightCard` (`packages/ui`) nhận groups/status/highlight/announcement và
  callback; không gọi API. `LiveScribeDraft` nối `useLiveScribe` hiện có (polling
  1750ms), giữ edit/lock/unlock/retry/xử lý version conflict. Diff dòng nằm ở
  lớp trình bày. `useTranscript` cấp transcript và tóm tắt theo handler hiện có.
- `Timeline` (`packages/ui`) nhận items, expandedId/onExpandedChange, trạng thái
  và retry. `MedicalRecordTimeline` nối `useMedicalRecordsByPatient`, loại record
  có appointment_id hiện tại và giữ newest-first. Đọc hồ sơ không đổi ô kết luận.
- `ImageViewer` (`packages/ui`) nhận image/comparison, renderImage, controls và
  headerExtra. Không gọi API; headerExtra nhận trạng thái/thời gian gọi từ trang.
  `ToothImagesPanel` lấy ảnh hiện tại qua adapter của record/`useClinicalContext`,
  lấy ảnh so sánh từ metadata hồ sơ trước đã tải. `AuthenticatedImage` giữ nguyên
  cơ chế ảnh có quyền truy cập; không thêm cache hoặc cách truyền token.
- `ConclusionPanel` (`packages/ui`) là editor controlled value/onChange, callback
  save/preview/summary, trạng thái tải/lỗi/nháp và recovery actions. Nó không gọi
  API hoặc tự lưu storage. `useConclusionDraft` lưu text/timestamp ở localStorage,
  khóa `${userId}:${appointmentId}`, TTL 24h, clear khi save thành công/logout.
  Khôi phục chỉ xảy ra khi bấm nút, không ghi đè server khi reload.
- `ConsultationReportA4Modal` nhận kết luận hiện tại, patient/record/clinical context
  cùng trạng thái các query sẵn có; retry dùng refetch. Rỗng có hướng dẫn, không
  tự tạo kết luận hay thông tin cơ sở. Handler lưu/PDF hiện có giữ nguyên.

`handleSave` tiếp tục POST `/doctor/diagnose` với appointment_id và diagnosis,
guard/invalidations hiện có. Xác nhận hoàn tất ca tách khỏi kết thúc video.
Thông báo lưu nằm tại một vùng polite trong kết luận, không lặp bằng success Toast.
Không thay contract, polling, hook dữ liệu hoặc thêm dependency trong Phase 5.
Các component chung có ví dụ trong `frontend/packages/ui/src/examples/`.

## Giới hạn backend

- Không có trường dị ứng/bệnh nền có cấu trúc; chỉ có ghi chú tiền sử dạng text.
- Draft AI không có id/timestamp/confidence từng dòng. Không dựng confidence UI;
  khóa diff trình bày dựa trên field và text chuẩn hóa.
- Hồ sơ không có tên bác sĩ, treatment riêng hoặc category. Dùng prescription
  nguyên bản; source dentai → AI, tele → Bác sĩ, thiếu source nhưng có chẩn đoán
  bác sĩ → Bác sĩ theo quyết định đã duyệt; còn lại ẩn nhãn nguồn.
- Ảnh không có bounding box, URL ảnh gốc, ngày chụp từng ảnh hoặc liên kết ảnh
  trước/cùng góc chụp. So sánh do bác sĩ chọn từ hồ sơ đã có ảnh. Chưa bật overlay.
- confidence_percent chỉ là độ tin cậy tổng thể nếu có; match_score là "Khớp".
  analyzed_at/pushed_at là thời điểm phân tích/đẩy dữ liệu, không phải ngày chụp.
- Autosave nháp kết luận chỉ cục bộ theo ngoại lệ được duyệt, không có API nháp.

## Kiểm chứng

Unit tests: diff dòng AI, insertion/snapshot, clinical view, local draft, timeline,
ảnh và viewport/PiP. Browser tests trong `frontend/apps/doctor-admin-app/tests/`:
`callScreen`, `mobileCall`, `callResponsive`, `viewerPolish`, `callAccessibility`,
`callStateAudit`, `liveScribeUi`, `medicalRecordTimeline`, `toothImages`.
Chạy Vite trước, rồi `node --test --test-concurrency=1 tests/<tên>.browser.test.mjs`.
Fixture nhận `PLAYWRIGHT_MODULE`, `BROWSER_EXECUTABLE`, `CALL_SCREEN_URL` và
`CALL_SCREEN_OUTPUT` qua môi trường; dùng Playwright có sẵn, không thêm dependency.

Ảnh và audit dùng dữ liệu fixture, giả lập transport LiveKit với MediaStream thật
trong Chrome. Kiểm tra DOM/srcObject/track identity, viewport 320/375/768/1024/1280/1920,
contrast và vùng bấm bằng DOM; visualViewport bàn phím được giả lập.
Chưa thay thế kiểm thử LiveKit thật, NVDA/VoiceOver, bàn phím và safe-area trên thiết bị thật.
