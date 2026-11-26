# Lễ tân đổi bác sĩ — hạng mục 4

Nhánh `feature/le-tan-doi-bac-si-kham`, kế thừa hạng mục 1–3.
Hợp đồng backend tại [doctor-reassignment.md](../backend/doctor-reassignment.md).

## Hành vi

- Lễ tân có nút **Đổi bác sĩ** trong danh sách và chi tiết lịch tư vấn đã
  xác nhận. Các thao tác xác nhận lịch cũ, đổi giờ, hủy và vắng mặt vẫn được giữ.
- Hộp thoại hiển thị bệnh nhân, bác sĩ hiện tại, giờ và thời lượng. Người dùng
  chọn bác sĩ thay thế và nhập lý do bắt buộc, dài 1–500 ký tự sau trim.
- Lựa chọn chỉ gồm bác sĩ đủ điều kiện, đang trực, còn trống toàn bộ khoảng
  giờ của lịch hẹn. Không dùng API đặt mới có mốc 60 phút để quyết định việc đổi.
- Mốc đổi là trước giờ khám ít nhất 30 phút. Giao diện dựa trên thời gian máy
  chủ, cộng cả thời gian chờ phản hồi và tự khóa khi hết hạn. Backend kiểm tra
  lại khi ghi dữ liệu.
- Giữ nguyên ID, bệnh nhân, giờ, thời lượng, trạng thái đã xác nhận, lý do
  khám và ngữ cảnh AI. Chặn lịch đã có phiên gọi, transcript hoặc bệnh án bác sĩ.
- Lịch và bác sĩ có phiên bản; nếu dữ liệu thay đổi khi hộp thoại đang mở,
  xóa lựa chọn cũ. Không tự chọn bác sĩ thay thế khác.

## Giao diện và xử lý lỗi

Dùng Dialog, Dropdown, Textarea, Button, Message và icon từ `@app/ui`, cùng
theme/provider/tiếng Việt PrimeReact hiện có. Không thêm dependency.

- Có trạng thái đang tải, lỗi/thử lại, không có bác sĩ thay thế và bị chặn đổi.
- Bấm xác nhận liên tiếp chỉ gửi một PUT. Khi đang gửi, khóa biểu mẫu, nút
  đóng, mask và Escape.
- Khi nhận 409, tải lại lịch/lựa chọn, giữ lý do và xóa bác sĩ đã chọn.
- Nếu mất phản hồi, chặn gửi tiếp và yêu cầu **Kiểm tra trạng thái hiện tại**.
  Thao tác này chỉ GET; nếu server đã đổi, hiển thị bác sĩ hiện tại. PUT lặp
  với revision cũ bị backend từ chối, không nhân lịch sử hay thông báo.
- Khi đổi tài khoản hoặc rời trang, callback cũ không hiển thị thành công,
  dữ liệu hay thông báo trên phiên mới.
- Thông báo `doctor_changed` làm mới danh sách lịch và xóa bộ nhớ đệm hồ sơ
  đang mở trước khi kiểm lại quyền. Bác sĩ cũ mất lịch; bác sĩ mới nhận lịch.

## Kiểm thử local đã thực hiện

### Tự động

- **35/35 kiểm thử backend mới đạt**, không bỏ qua: 8 HTTP/audit, 25 PostgreSQL
  và 2 migration. Bao gồm mốc đúng 30 phút, chờ khóa đến quá hạn, tranh chấp,
  rollback, giữ AI, phiên lễ tân bị thu hồi và chặn đường vòng qua đổi giờ cũ.
- **20/20 kiểm thử frontend/SDK đạt**: 3 ca SDK đổi bác sĩ và 17 ca đặt lịch
  của hạng mục trước.
- Bản dựng production hai ứng dụng Tele và lint đạt.
- Hồi quy liên quan: 200 ca được thu thập, 191 đạt, 9 bỏ qua; không có lỗi.
  Sáu ca cần dịch vụ LiveKit thực và ba ca cần CSDL audit riêng chưa được cấu
  hình trong stack local. Đây là bộ kiểm thử liên quan, không phải toàn bộ dự án.

### Trình duyệt và API thật

- Lễ tân đổi một lịch có ca AI từ bác sĩ An sang bác sĩ Bình: chỉ một PUT
  khi bấm liên tiếp, revision tăng một, các trường lịch và AI giữ nguyên.
- Bác sĩ cũ tự mất lịch đang mở, bác sĩ mới tự nhận lịch qua WebSocket.
  Hồ sơ đang mở của bác sĩ cũ tải lại và nhận 403; bác sĩ mới đọc được.
  Bác sĩ cũ không xin được token cuộc gọi của lịch đã chuyển.
- Bệnh nhân, bác sĩ cũ, bác sĩ mới và lễ tân đều có thông báo trong DB/API.
  Nhật ký nghiệp vụ ghi action, ID lịch và kết quả, không chứa lý do tự do.
- Mất ACK sau khi server lưu: nút kiểm tra chỉ đọc trạng thái, không gửi PUT
  lần hai. Gửi lại revision cũ trả 409, không làm tăng revision.
- Dùng worker delivery thật với ba sự kiện của chính lịch minh họa: dentAI
  nhận tạo lịch và hai lần đổi bác sĩ theo đúng thứ tự sequence, đều ACK 200.
  Bác sĩ và sequence trong metadata ở receiver khớp từng bước.

### Phản hồi có kiểm soát

Đã kiểm tra tải danh sách lỗi/thử lại, danh sách rỗng, deadline tự hết hạn,
409 giữ lý do và xóa lựa chọn, mobile 390px không tràn ngang, vùng cuộn và
Escape. Khi đổi tài khoản qua SSO lúc PUT đang chờ, hộp thoại và thông báo của
phiên lễ tân cũ không xuất hiện trên giao diện bác sĩ.

## Giới hạn và chuẩn bị triển khai

Mã và migration mới chỉ chạy trên local; chưa triển khai server. Cần gộp
hạng mục 1 → 2 → 3 trước hạng mục này. Migration thêm lịch sử với mặc định
`[]`, giữ dữ liệu cũ và từ chối downgrade làm mất lịch sử đã phát sinh.
Worker outbox hiện có phải hoạt động khi triển khai để đồng bộ sang dentAI.

Chưa thay đổi mốc mở phòng trước giờ khám 10 phút của hạng mục tiếp theo.
Không kiểm thử lại cuộc gọi RTC hai phía hoặc domain production trong hạng mục 4.
Ảnh, script, tài khoản và fixture minh họa chỉ lưu local, không đưa lên Git.
