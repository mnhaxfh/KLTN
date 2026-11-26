# Hạng mục 2 — Tạo lịch chọn bác sĩ và tự xác nhận

## Hợp đồng API

`POST /api/v1/appointments` chỉ dành cho bệnh nhân đã đăng nhập.

Header bắt buộc: `Idempotency-Key: <UUID>`. Client sinh một khóa cho mỗi lần
đặt lịch mới và giữ nguyên khóa khi gửi lại do lỗi mạng hoặc chưa nhận phản hồi.

Body:

```json
{
  "doctor_id": "11111111-1111-4111-8111-111111111111",
  "scheduled_at": "2030-11-02T10:00:00+07:00",
  "reason": "Tư vấn kết quả chẩn đoán",
  "medical_record_id": null,
  "context_ref": null,
  "chat_session_id": null,
  "twin_id": null
}
```

- `doctor_id`, `scheduled_at` bắt buộc. Các tham chiếu hồ sơ/phiên tư vấn là UUID.
- `reason` không bắt buộc, tối đa 500 ký tự, bỏ khoảng trắng đầu/cuối.
- `context_ref` nếu có gồm `case_ref`, `image_ref` của ảnh trong hồ sơ AI đã chọn.
- Bệnh nhân không được gửi `patient_id`, `slot_id`, `status` hoặc tự đặt mốc cutoff.
- API trả `201` với `AppointmentOut`, `status: confirmed`, bác sĩ và giờ đã chọn.
  Lịch mới được bàn giao cho bác sĩ ngay; không cần lễ tân duyệt.

## Quy tắc đặt lịch

1. Kiểm tra lại tài khoản bệnh nhân, phiên đăng nhập và điều kiện bác sĩ đang
   hoạt động, đã duyệt, đúng danh tính theo chính sách tích hợp.
2. Giờ bắt đầu phải cách thời gian máy chủ **ít nhất 5 phút**. Kiểm tra lại sau
   khi chờ khóa dữ liệu để thời gian chờ không làm vượt mốc cho phép.
3. Chỉ chiếm slot `AVAILABLE` của đúng bác sĩ, đúng ngày và lịch trực đang bật.
   Không tự ghép sang bác sĩ khác khi giờ đã hết chỗ.
4. Hai bệnh nhân chọn cùng một giờ của cùng bác sĩ: chỉ một giao dịch thành công.
   Một bệnh nhân không được có các lịch `pending`, `confirmed`, `rescheduled`
   giao nhau, kể cả chọn bác sĩ khác hoặc gửi đồng thời bằng khóa khác.
   So sánh cả khoảng khám `[bắt đầu, kết thúc)`; hai lịch nối tiếp được phép.
   Đổi giờ cũng kiểm tra dưới cùng khóa bệnh nhân, bỏ qua chính lịch đang đổi.
   Lịch đã hủy/hoàn tất/vắng mặt không chặn đặt mới; phát lại khóa cũ vẫn trả
   lịch đã tạo và không tạo lại thông báo hoặc sự kiện.
5. Hồ sơ AI phải tồn tại, chưa xóa và thuộc bệnh nhân. Tham chiếu ảnh phải nằm
   trong hồ sơ đó. Hồ sơ đã có kết quả bác sĩ giữ nguyên lịch và nội dung cũ;
   lịch mới chỉ tái sử dụng tham chiếu AI hợp lệ, không chuyển bệnh án cũ sang.
6. Phiên tư vấn nếu đính kèm phải thuộc bệnh nhân; bác sĩ AI phải đang hoạt động
   và khớp với phiên. Bác sĩ AI tư vấn sơ bộ có thể khác bác sĩ khám được chọn.

## Chống gửi lại và lưu bền vững

- Khóa yêu cầu được lưu theo cặp `(patient_id, request_key)` với ràng buộc duy nhất.
- Cùng bệnh nhân, cùng khóa, cùng nội dung đã chuẩn hóa: trả cùng lịch hẹn cũ;
  không tạo lại slot, sự kiện hoặc thông báo, kể cả khi lịch đã qua mốc đặt trước.
- Cùng khóa nhưng đổi bác sĩ, giờ, lý do hoặc tham chiếu: trả `409`.
  Yêu cầu đặt lịch mới phải dùng khóa mới.
- Khóa của bệnh nhân khác không cho phép đọc hoặc phát lại lịch của người đó.
- Lịch đã hủy vẫn được trả đúng trạng thái hiện tại khi phát lại khóa cũ;
  phát lại không khôi phục lịch đã hủy.
- Slot, lịch hẹn `confirmed`, liên kết hồ sơ AI, khóa chống gửi lại,
  webhook outbox và thông báo trong DB cùng commit hoặc cùng rollback.
- Thông báo được lưu cho bệnh nhân, bác sĩ được chọn và các lễ tân đang hoạt động
  đủ điều kiện danh tính. Lỗi WebSocket/push sau commit không đổi kết quả thành
  đặt thất bại; thông báo đã lưu vẫn có trong danh sách thông báo.
- Xóa ngày trực khóa lịch và slot trước khi kiểm tra giờ đã đặt, tránh xóa lịch
  vừa được đặt hoặc đổi giờ đồng thời.

## Mã lỗi

| HTTP | Trường hợp |
| --- | --- |
| `400` | Chưa đủ 5 phút; tham chiếu ảnh/phiên không nhất quán |
| `401` | Chưa đăng nhập; tài khoản/phiên không còn hợp lệ |
| `403` | Vai trò không được đặt lịch bệnh nhân |
| `404` | Hồ sơ AI hoặc phiên tư vấn không có quyền truy cập/không tồn tại |
| `409` | Bác sĩ/giờ không còn khả dụng; bệnh nhân có lịch giao nhau; khóa đã dùng với nội dung khác; bệnh án cũ không có tham chiếu AI để tái sử dụng |
| `422` | Thiếu bác sĩ/khóa UUID; sai kiểu UUID/ngày; lý do quá dài hoặc có trường ngoài hợp đồng |

Không trả khóa yêu cầu hoặc hash nội dung trong `AppointmentOut`.

## Migration và phạm vi triển khai

- Migration `p4f5a6b7c8d9` thêm bảng `appointment_booking_requests` sau
  `o3e4f5a6b7c8`. Không đổi hàng lịch hẹn cũ `pending` hoặc `rescheduled`.
- Downgrade chỉ được xóa bảng khi chưa có khóa đã lưu, tránh làm mất khả năng
  chống tạo trùng sau khi client gửi lại yêu cầu.
- Nhánh này phụ thuộc hạng mục 1 (PR #107).
- Giao diện/SDK cũ chưa gửi bác sĩ và header mới. Phải hoàn thành hạng mục giao
  diện đặt lịch trước khi deploy; không triển khai riêng backend này với client cũ.
- Quy tắc đổi bác sĩ trước 30 phút xem `doctor-reassignment.md`; chính sách
  vào phòng theo vai trò và bác sĩ mở sớm xem `call-join-window.md`.
  Luồng lễ tân đổi giờ hiện có giữ nguyên.
