# Giao diện bệnh nhân Tele dùng PrimeReact

> Luồng đặt lịch mới theo bác sĩ và tự xác nhận được cập nhật tại
> [BOOKING_UI_REVIEW.md](BOOKING_UI_REVIEW.md). Phần dưới ghi nhận đợt chuyển
> giao diện PrimeReact trước đó; các mô tả hai chế độ AI/Khác và payload đặt
> lịch cũ đã được thay thế trong tài liệu mới.

## Phạm vi hạng mục 5

Feature `feature/primereact-tele-giao-dien-benh-nhan`, kế thừa hạng mục 1–4.

| Giao diện | Component |
| --- | --- |
| Tổng quan đang sử dụng (`/`) | Button và Card; giữ nội dung và hai ảnh giới thiệu |
| Đặt lịch khám (`/book`) | Calendar, RadioButton, Dropdown, ProgressBar, Card, Tag, Message, Skeleton, Textarea và Button |
| Tóm tắt lịch trên mobile | Dialog chung, khóa đóng khi đang gửi |
| Lịch khám (`/appointments`) | Card, TabMenu, Paginator, Tag, Dialog hủy lịch và Textarea |
| Kết quả khám | Dialog qua A4Sheet, Message, Skeleton và Button; giấy giữ HTML phục vụ in |
| Chi tiết bệnh án (`/medical-records/:id`) | Card, Message, Skeleton và Button |
| Phiếu PDF | Dialog chung và AuthenticatedPdf; có nút tải lại |
| Trạng thái chưa đăng nhập/sai role | Card và Button; giữ liên kết và guard hiện có |

## Đối chiếu nền tảng và quy ước

- Dùng `@app/ui` và provider/theme/locale chung theo `UI_FOUNDATION.md`.
  Không thêm dependency, provider tại trang hay chỉnh CSS theme đã sinh.
- Icon qua DentAiIcons; màu giao diện dùng token dentAI. Bảng màu MGI giữ
  nghĩa lâm sàng hiện có. Chỉ báo AI giữ thuật toán hiện có, chưa thay cách tính.
- Calendar dùng ngày thuần; giờ lịch hẹn hiển thị và nhóm theo GMT+7.
  Payload giữ ISO của khung giờ do API cung cấp.
- API trả mảng nên lọc/phân trang ở client. Giữ bộ lọc và trang trong URL;
  đổi bộ lọc về trang 1, tải lại URL giữ trạng thái. Không bật lazy giả.
- Trạng thái dùng Tag qua Badge; lỗi tải có Message và thử lại, thành công
  dùng Toast chung. Lỗi đặt/hủy lịch giữ thông báo từ API và nội dung đang nhập.
- Dialog quản lý portal, focus và Escape. Kết quả dài có vùng cuộn riêng;
  CSS in kế thừa A4Sheet, chỉ hiện giấy và mở toàn bộ nội dung dài.
- Bố cục kiểm tra tại 375, 768 và 1440px. Nút thao tác/ô ngày có vùng bấm 44px,
  input dùng kích thước mobile từ nền tảng. Thanh xác nhận mobile chừa safe-area.
  Điều hướng dùng khung dentAI đã thống nhất ở hạng mục 2.

## API và hành vi

Giữ API lịch trống, danh sách bác sĩ, đặt lịch, hủy lịch, hồ sơ bệnh nhân,
bệnh án và PDF có xác thực. Giữ payload ca/ảnh SSO và API kiểm tra quyền;
không thêm endpoint hoặc cấp quyền mới.

Các điều chỉnh để tránh lỗi khi đổi giao diện:

- Không xác nhận khi giờ đã chọn không còn trong dữ liệu hiện tại hoặc truy
  vấn lịch đang tải/lỗi. Đổi tháng/ngày bỏ khung giờ cũ; chống gửi lặp.
- Danh sách AI tải muộn giữ chế độ Khác và triệu chứng người dùng đang nhập.
  Chọn ca khác không bị tham chiếu SSO ban đầu tự đổi lại.
- Đặt lịch Khác không đính kèm hồ sơ/kết quả AI. Đặt từ AI giữ đúng
  `medical_record_id` và `context_ref` của ca/ảnh đang chọn.
- Hủy lịch yêu cầu lý do; lỗi giữ nội dung để thử lại. Đang gửi không đóng
  hộp xác nhận hoặc chỉnh nội dung.
- Query dữ liệu riêng gắn danh tính; đổi tài khoản/context reset bản nhập và
  cửa sổ cũ. Prefix invalidation hiện có vẫn dùng được.
- Kết quả tải lỗi/chưa hoàn tất không cho in như bản đầy đủ. PDF chỉ tải khi
  mở, gửi Bearer đến backend và đưa blob URL vào iframe; không dùng URL MinIO.
- Bỏ lời hứa SMS chưa triển khai và nhãn HIPAA chưa có cơ sở trong trang đặt lịch.

## Kiểm thử local

Production build Web, Tele staff và Tele patient đạt. Patient lint còn cảnh báo
`err` không dùng trong ChatPage cũ; file sửa không có cảnh báo. Vite còn cảnh
báo bundle lớn, chưa xử lý tách bundle ở hạng mục này.

Đã kiểm tra với API local thật: đặt lịch thường, đặt từ ca/ảnh AI qua SSO,
giờ gửi theo GMT+7, không gửi lặp, hủy lịch có lý do, lọc/phân trang 10+3 lịch,
tải lại URL, hồ sơ/kết quả khám. Lịch tạo trong kiểm thử đã hủy.

Kiểm tra lỗi/rỗng/tải chậm bằng phản hồi có kiểm soát: lỗi đặt lịch 500, hủy
lịch 409, lỗi tải lịch và thử lại, tháng không có lịch, đổi tháng bỏ giờ cũ,
giữ triệu chứng khi danh sách AI tải muộn. Kiểm tra vùng cuộn, focus/Escape,
mobile một hộp kết quả, không tràn ngang và chế độ in chỉ chứa giấy.

PDF: dùng chi tiết bệnh án thật và giả lập phản hồi PDF tại đúng API media
để kiểm tra Bearer, 403, tải lại, blob iframe và đóng trên mobile. Môi trường
kiểm thử này chưa có MinIO: chưa xác nhận tải file PDF thật từ kho dữ liệu.

SSO bệnh nhân kiểm tra ba đích, không tải dữ liệu riêng trước khi đổi vé,
khung ổn định, vé hết hạn thử lại giữ ca/ảnh và đích không hợp lệ có fallback.
Ảnh, fixture, script và báo cáo chi tiết chỉ lưu local, không đưa lên Git.

## Phần tiếp tục

Cuộc gọi và LiveKit chuyển ở hạng mục 6. Chưa kiểm thử lại cuộc gọi hai phía,
GPU/CBCT, toàn bộ năm role hoặc domain production trong hạng mục này.

Dashboard, Chat và danh sách medical-records legacy tiếp tục bị chuyển hướng
theo route hiện có; không đưa các trang đã ẩn trở lại menu. Hồ sơ vẫn mở dentAI.
Tìm kết quả theo appointment hiện giữ cách lấy danh sách rồi đọc chi tiết;
tối ưu truy vấn phía backend là việc riêng tiếp theo.

## ĐC-05 — Bệnh nhân phản hồi điều chỉnh lịch khám

- Thẻ lịch có trạng thái đề nghị/phương án và nút mở chi tiết; tab Điều chỉnh
  giữ cả phương án đã xử lý để tra biên nhận. Đề nghị mới được ưu tiên hơn
  nhãn biên nhận của đề nghị cũ trên cùng lịch.
- Cửa sổ cho biết lịch chính thức, bác sĩ/giờ trước và sau, thời lượng,
  nội dung lễ tân gửi, hạn xác nhận và các phiên bản trước. Không hiện lý do
  nội bộ, ghi chú điện thoại, mức khẩn cấp hoặc lịch sử nhân viên.
- Đồng ý/Không đồng ý gọi API web của bệnh nhân bằng revision phương án và
  khóa ổn định. Không tự khai danh tính/kênh/hạn; không sửa lịch trước kết quả.
  Bản cũ, bản đã xử lý, hết hạn hoặc không còn phù hợp không có nút quyết định.
- Khi chưa rõ kết quả, giữ đúng phản hồi/khóa và khóa các thao tác khác;
  gửi lại không áp dụng lần hai. Xung đột tải lại dữ liệu và hiển thị biên nhận
  nếu lễ tân đã xử lý. Lỗi quyền ẩn dữ liệu cũ, có thử lại.
- Biên nhận ghi rõ phản hồi trực tiếp hoặc lễ tân thực hiện hộ, tên lễ tân,
  thời điểm và kết quả. Bệnh nhân tự hủy theo chính sách cũ; làm mới cả trạng
  thái phương án để không phản hồi lịch đã hủy.
- Thông báo Tele về điều chỉnh mở đúng `appointment_id` trong Lịch khám,
  không phụ thuộc tab/trang hiện tại. Mã không hợp lệ không gọi API chi tiết;
  mã của tài khoản khác bị backend chặn và cửa sổ không hiện dữ liệu riêng.
  Thông báo đặt mới vẫn mở danh sách như trước.
- PrimeReact/theme/biểu tượng chung; cửa sổ cuộn, nút dùng được ở 390px,
  không tràn ngang. Không đưa các trang legacy bị ẩn trở lại.

Đã chạy local: 67 ca backend (5 projection mới và 62 hồi quy), 30 ca client,
build hai app và lint file sửa đạt. UI thật qua SSO: từ chối giữ lịch,
đồng ý mất ACK/gửi lại cùng khóa, bấm lặp, bệnh nhân/lễ tân xác nhận đồng thời,
slot bị tài khoản khác đặt mất, bệnh nhân tự hủy, xem biên nhận điện thoại,
thông báo mở đúng lịch, bản cũ, lỗi quyền/thử lại, hết hạn và mobile.

ĐC-06 bổ sung thông báo toàn chu trình, đích SSO từ dentAI tới đúng mã lịch,
tải bù khi online/reconnect và tác vụ hết hạn chủ động. Phương án hết hạn
không làm lịch tự hủy; vẫn mở được lịch sử/biên nhận theo quyền bệnh nhân.
Đợt này không kiểm thử media hai phía/GPU hoặc toàn repository; không deploy
server. Ảnh/script/log/phiên đăng nhập kiểm thử chỉ lưu local ngoài Git.
