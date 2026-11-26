# Hạng mục 7 — Giao diện chuyên biệt của Tele

## Phạm vi

Feature `feature/primereact-tele-trang-chuyen-biet` nối tiếp giao diện cuộc gọi
ở `CALL_UI_REVIEW.md`. Chỉ chuyển giao diện các route đang hoạt động, sử dụng
provider, theme, locale, icon và component chung theo `UI_FOUNDATION.md`.

| Màn hình | Thành phần và hành vi |
| --- | --- |
| `/doctor/patients/:patientId` | Card hồ sơ, Skeleton/Message và thử lại; danh sách bệnh án phân trang 10 dòng bằng Paginator, giữ `records_page` trên URL; Dropdown lịch đã xác nhận, Textarea và Button lưu chẩn đoán |
| `/medical-records/:id` của bác sĩ | Card thông tin/AI, Textarea và Button; giữ quyền chỉ đọc, bản nhập khi lưu lỗi, xác nhận khi bấm quay lại; Dialog cho phiếu A4/PDF |
| `DentAIResultPanel` dùng ở bệnh án và cuộc gọi | Card, Dropdown chọn ảnh, Tag MGI, Message tải lỗi/thử lại và Dialog phóng to có focus/Escape |
| Chờ duyệt/từ chối | Card, Tag, Button đăng xuất chung và icon dentAI; giữ guard hiện có |
| Đăng nhập dự phòng của Tele staff | Card, Button liên kết về đăng nhập dentAI, icon chung |

## Quy ước và hành vi

- Không thêm dependency vào dự án, provider PrimeReact ở từng trang, `pt`,
  `unstyled` hoặc sửa CSS theme đã sinh. Component tương tác qua `@app/ui`;
  dùng token màu, nhãn tiếng Việt, vùng bấm tối thiểu 44px.
- API hồ sơ trả mảng nên phân trang tại client. Trang URL không hợp lệ được
  quy về trang đầu; vượt số trang thì hiển thị trang cuối hiện có.
- Giữ bảng màu MGI 0–4, thứ tự răng FDI, chỉ số khớp, mô tả và các dữ liệu AI.
  Chấm màu lâm sàng dùng bảng màu cũ; giấy A4/ảnh vẫn là nội dung chuyên biệt.
- Ảnh riêng tiếp tục tải Bearer qua Tele backend rồi hiển thị bằng Blob URL.
  `AuthenticatedImage` có thêm fallback tải/lỗi tùy chọn, tương thích các nơi
  dùng cũ. Abort và thu hồi Object URL vẫn hoạt động khi đổi ảnh hoặc unmount.
- Đổi nguồn ảnh, ca bệnh hay danh tính bỏ lựa chọn/lỗi và đóng ảnh phóng to cũ.
  Cache hồ sơ và bệnh án có thêm tài khoản trong query key; không đổi API.
- Chỉ bác sĩ có `record.doctor_id` khớp tài khoản được sửa kết luận/đơn thuốc.
  Quyền đọc và API lưu tiếp tục được backend kiểm tra. Không mở thêm route hay
  cấp quyền từ giao diện. Nhập chẩn đoán mới chỉ chọn lịch đã xác nhận còn tồn tại.
- Lưu chẩn đoán chặn nội dung trắng và thao tác lặp; lỗi giữ bản nhập để thử lại.
  Refetch không ghi đè nội dung bệnh án đang chỉnh sửa. Bấm quay lại khi có thay
  đổi chưa lưu yêu cầu xác nhận.
- Lưu thay đổi trước khi tạo A4 để phiếu dùng kết luận đã lưu. Nếu có ảnh mà
  ảnh chưa tải/giải mã thành công, không cho in hoặc lưu PDF; lỗi có nút tải lại.
  Xem PDF đã lưu có nút tải lại, tiếp tục dùng `AuthenticatedPdf` và API riêng.

## Các trang cũ và ngoại lệ

Các route retired vẫn chuyển hướng theo `routePolicy.ts`; không khôi phục
dashboard Tele, danh sách bệnh án độc lập, phê duyệt admin Tele, chat/AI riêng
của bệnh nhân. Profile và đăng nhập/đăng ký tiếp tục dùng dentAI.

Tại thời điểm hạng mục 7, một số file cũ còn trong cây mã nhưng không được import/mount:
DashboardPage, DoctorApprovalPage, LoginPage/RegisterPage riêng; ChatPage,
ImageAnalysisPage, ProfilePage, TwinSelectPage của bệnh nhân và các wrapper UI cũ.
Không coi chúng là giao diện đang hoạt động; đã được kiểm kê/dọn ở hạng mục 8
theo `REGRESSION_UI_REVIEW.md`.

Ngoại lệ chủ động: input chọn file CSV, video/audio LiveKit, ảnh và iframe PDF,
giấy HTML A4 phục vụ in/xuất PDF; liên kết/trigger phức hợp theo nền tảng chung
đã có Ripple. Không cần thay các phần tử chuyên biệt này bằng form widget.

## Kiểm thử local

Web production build, Tele staff/patient build đạt. File sửa sạch lint; còn
warning cũ ở compat button và ChatPage bệnh nhân, Vite cảnh báo bundle lớn.

- SSO thật từ dentAI sang Tele bằng bác sĩ demo; hồ sơ tải API thật, phân trang
  giữ URL qua reload; chẩn đoán lỗi 409 giữ bản nhập, thử lại bằng API thật.
- Bệnh án của bác sĩ cũ ở lịch được phân công lại chỉ đọc; bệnh án/hồ sơ ngoài
  quyền trả 403 thật, không hiện form/dữ liệu riêng. GET lỗi 500 có thử lại.
- Ảnh thật qua API có Bearer và Blob URL; loading, đổi ảnh, lỗi/thử lại;
  thứ tự FDI và MGI/độ khớp giữ nguyên. Dialog giữ focus và đóng bằng Escape.
- Kết luận trắng không lưu; lỗi PUT giữ bản nhập; thử lại lưu thật, refetch giữ
  kết quả. Bấm quay lại có thể hủy và giữ nháp; bản chưa lưu không tạo A4.
- A4 có ảnh lỗi/đang tải chặn in/lưu; tải lại ảnh thật thành công. Tạo PDF,
  upload vào MinIO và tải lại qua backend thật đạt, file 206.163 byte, header PDF.
  Lỗi đọc PDF 403 có thể thử lại; iframe nhận Blob URL.
- Chờ duyệt/từ chối kiểm bằng dữ liệu client có kiểm soát, không thay tài khoản
  thật ở backend; guard không hiện form. Context chưa đăng nhập dẫn về dentAI.
- Kiểm tra 375/768/1440px, không tràn ngang; kiểm tra route retired vẫn chuyển
  hướng. Kiểm thử `resolveCallClinicalView` tiếp tục đạt 9 tình huống.

Các lỗi 409/500 và lỗi tải ảnh/PDF được chèn có kiểm soát tại trình duyệt;
lượt thử lại gọi API thật. Kiểm tra ngoài quyền 403 dùng dữ liệu backend thật.

Ảnh, fixture, cấu hình, log và báo cáo chi tiết chỉ lưu local, không đưa lên Git.
Không thao tác server .31. Hạng mục này không xác nhận cuộc gọi qua Internet,
AI thật, quy trình phê duyệt backend hoặc toàn bộ năm role; hồi quy tổng hợp
tiếp tục ở hạng mục 8.
