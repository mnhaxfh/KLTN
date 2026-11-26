# Đồng bộ thông báo và màn hình lịch hẹn

## Đối chiếu kế hoạch

- Hạng mục 5 của kế hoạch gốc: thông báo và đồng bộ giữa các màn hình.
- Hạng mục 6: cho vào phòng từ 10 phút trước giờ khám, được triển khai tại PR #111.
- Nhánh này thực hiện cập nhật màn hình của hạng mục 5, kế thừa các PR đặt lịch và đổi bác sĩ.

## Cách hoạt động

- Thông báo đặt lịch/đổi bác sĩ và webhook đã được lưu trong giao dịch nghiệp vụ ở backend. Lỗi phát realtime sau commit không làm lịch đã đặt trở thành thất bại.
- Tele làm mới lịch, chi tiết, tổng quan và lịch trống khi nhận sự kiện lịch hẹn. Không lấy nội dung thông báo làm dữ liệu có thẩm quyền; API vẫn kiểm tra quyền.
- Khi đổi bác sĩ, xóa bộ nhớ đệm chi tiết và hồ sơ liên quan trước khi tải lại theo quyền hiện tại.
- WebSocket tự nối lại với khoảng chờ tăng từ 1 đến tối đa 30 giây. Đăng xuất, thay token hoặc mã đóng 4401 sẽ dừng kết nối cũ.
- Khi nối lại, quay về tab hoặc sau 30 giây trên tab hiển thị, tải lại dữ liệu để bù sự kiện đã bỏ lỡ. Không chạy tải định kỳ trên tab ẩn.
- Tổng quan dentAI, gồm khối ngày trực/lịch hẹn riêng của bác sĩ và tổng quan lễ tân, cập nhật định kỳ 30 giây và khi quay về tab, sau khi webhook được xử lý. Khối lịch bác sĩ còn tải bù khi có mạng trở lại, không gửi chồng request và bỏ phản hồi của hiệu ứng/tài khoản cũ. Đây là đồng bộ có độ trễ, không bảo đảm tức thì giữa hai backend khi mạng lỗi.
- Bộ nhớ đệm tổng quan Tele có khóa tài khoản. Phản hồi của hiệu ứng cũ không được ghi vào tổng quan dentAI sau khi hiệu ứng đã hủy.
- Tranh chấp đổi bác sĩ bị PostgreSQL hủy do deadlock hoặc serialization failure sẽ rollback toàn bộ và trả HTTP 409 để người dùng tải lại. Không tự retry thao tác bằng thông tin có thể đã cũ. Các lỗi DB khác vẫn được báo như trước.
- Không tự chuyển lịch pending cũ thành confirmed, không sửa dữ liệu production.

## Kiểm thử

```powershell
node --test tele/frontend/packages/api-client/tests/appointmentSync.test.ts
```

Kiểm thử kết nối giả lập: nối lại sau mất mạng, backoff, online không tạo socket trùng, thông điệp sai, đổi tài khoản, đăng xuất và thu hồi phiên. Kiểm thử bộ nhớ đệm: sự kiện lịch hẹn, thay bác sĩ, thông báo chat và tải bù sau nối lại.

Backend dùng các bộ kiểm thử hiện có với PostgreSQL local riêng:
- Tele: `tests.test_selected_doctor_booking`, `tests.test_doctor_reassignment_postgres`.
- dentAI: `apps.telemedicine.test_durable_sync`, `apps.telemedicine.test_notifications`.

## Kiểm thử sau rà soát ngày 24/10/2026

- PR #108 bổ sung kiểm tra lịch giao nhau của cùng bệnh nhân trong đặt mới và đổi giờ. 55/55 kiểm thử đặt lịch/API/tranh chấp đạt, gồm 11 kiểm thử mới: trùng giờ ở bác sĩ khác, giao một phần, bao nhau, nối tiếp, trạng thái cũ, gửi lại và đổi giờ đồng thời.
- Bản tích hợp chạy 104 kiểm thử backend: 101 đạt, 3 ca RTC attendance cần LiveKit/SDK riêng bị bỏ qua. Các nhóm chạy gồm chống giao nhau, đổi bác sĩ, cửa sổ mở phòng và vắng mặt. Không coi đây là toàn bộ bộ test dự án.
- Client/SDK/khóa yêu cầu và cơ chế làm mới tab: 39/39 đạt (34 ca hiện có, 5 ca mới).
- Build production và lint các phần sửa đạt; build production hai ứng dụng Tele cũng đạt. Docker frontend local build và chạy được bản mới.
- Trình duyệt với API/DB thật: bệnh nhân tạo lịch confirmed với bác sĩ An; bác sĩ/lễ tân Tele nhận lịch. API từ chối yêu cầu cùng bệnh nhân cùng giờ với bác sĩ Bình bằng 409.
- Đổi sang bác sĩ Bình giữ nguyên ID, thời gian và lý do khám. Tele bỏ lịch khỏi bác sĩ cũ, thêm cho bác sĩ mới; bệnh nhân nhận bác sĩ mới. Khối lịch của bác sĩ Bình trên dentAI tự cập nhật bằng polling, khoảng 13 giây ở lượt đo; quay lại tab bác sĩ An sẽ bỏ lịch đã chuyển.
- Đóng socket và ngắt mạng bác sĩ cũ khi chuyển lịch: đã xác nhận sự kiện bị bỏ lỡ, WebSocket được mở lại, lịch đệm cũ bị loại sau khi có mạng/quay về tab mà không reload. API của bác sĩ cũ trả 403.
- Dùng hàm delivery thật của worker, giới hạn riêng các sự kiện của lịch fixture local; receiver dentAI ACK 200 cho chuỗi tạo và đổi bác sĩ. Không coi môi trường local này đã kiểm thử vận hành worker nền liên tục.

Ảnh, log, script và thông tin đăng nhập kiểm thử chỉ lưu local, không đưa lên Git. Chưa triển khai server; lượt sửa này không chạy lại RTC hai phía hoặc thiết bị camera/microphone thật. Các mốc 60/30/10 phút tiếp tục do backend quyết định.
