# Cửa sổ tham gia cuộc gọi

Bác sĩ phụ trách hiện tại được vào phòng của lịch hẹn **đã xác nhận** ngay, không phải chờ đến trước giờ khám 10 phút. Bệnh nhân được vào từ đúng **10 phút trước giờ khám**, hoặc sớm hơn khi bác sĩ đã kết nối LiveKit để mở phiên hiện tại.

Không thêm cột, bảng hoặc migration cho thay đổi này. Backend đọc biên nhận webhook LiveKit có chữ ký (`participant_joined`/`track_published`) trong bảng `livekit_events` đã có, đúng identity bác sĩ và log phiên gọi. Việc cấp JWT, tạo log hoặc chỉ mở URL chưa đủ. Log phải cùng revision, cùng bác sĩ/bệnh nhân hiện tại, chưa kết thúc và chưa bị thu hồi. Khi phòng hết hạn, bệnh nhân không thể dùng bằng chứng cũ để tạo phòng thay thế trước mốc 10 phút.

Khi webhook chưa tới, GET trạng thái phòng và POST join kiểm tra bác sĩ đang hiện diện trong LiveKit; fallback này chỉ đọc, không ghi bằng chứng mới vào DB. Nếu webhook chưa được lưu và bác sĩ đã rời phòng, bệnh nhân chưa được vào sớm cho đến khi có bằng chứng hợp lệ hoặc tới mốc 10 phút. Danh sách lịch chỉ đọc biên nhận đã lưu nên có thể còn báo chờ khi trang phòng đã cho vào bằng kiểm tra hiện diện trực tiếp.

`app.services.appointment_attendance.call_join_now()` là đồng hồ chung cho policy danh sách, chi tiết lịch hẹn và API video. Thời gian nhập không có múi giờ được hiểu là giờ Việt Nam; thời gian có múi giờ được quy về cùng một thời điểm trước khi so sánh. Mốc mở phòng vẫn đúng khi đi qua nửa đêm, tháng hoặc năm.

## Các trường phản hồi

Danh sách và chi tiết lịch hẹn dùng `time_policy()` và thêm hai trường có mặc định tương thích dữ liệu cũ trong `AppointmentOut`:

| Trường | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `join_opens_at` | datetime hoặc null ở schema cũ | Giờ khám trừ 10 phút, phản hồi policy có múi giờ `+07:00`. |
| `join_too_early` | boolean, mặc định false | True với bệnh nhân khi lịch `confirmed`, còn trước mốc 10 phút và chưa có bằng chứng bác sĩ mở phiên hiện tại. Với bác sĩ phụ trách luôn false. |

`GET /video/room/{appointment_id}` giữ phân quyền xem lịch hiện có và thêm `join_opens_at`, `join_too_early`, `server_time`, `attendance_deadline`, `schedule_revision`. Các mốc policy trả về có múi giờ `+07:00`. Client dùng `server_time` và `join_opens_at` để hẹn tải lại trạng thái gần giờ mở, và dùng `can_join` cùng `join_block_reason` để hiển thị hành động. Việc chưa tới giờ mở phòng không phải lỗi phân quyền của API xem trạng thái.

Ví dụ lịch khám lúc 09:00 GMT+7:

```json
{
  "can_join": false,
  "join_block_reason": "Bạn có thể tham gia từ 10 phút trước giờ khám hoặc khi bác sĩ đã vào mở phòng. Phòng gọi mở lúc 08:50 ngày 27/10/2026 (GMT+7).",
  "join_opens_at": "2026-10-27T08:50:00+07:00",
  "join_too_early": true,
  "server_time": "2026-10-27T08:49:59+07:00",
  "attendance_deadline": "2026-10-27T09:40:00+07:00",
  "schedule_revision": 0
}
```

Tại 08:50:00, `join_too_early` trở thành false và lịch đã xác nhận có thể tham gia nếu các kiểm tra quyền, tài khoản và phòng hiện hành hợp lệ. Các trạng thái khác `confirmed` luôn có `can_join=false` và `join_too_early=false`.

## Cấp token và khóa đồng thời

`POST /video/join` trả HTTP 409 cho bệnh nhân trước giờ mở nếu chưa xác minh được bác sĩ mở phiên hiện tại, trước khi tạo log/phòng mới hoặc cấp token. API trạng thái phòng và POST join có thể đối soát participant LiveKit nếu webhook chưa tới. Lỗi đối soát trả 503 để thử lại, không tự cấp quyền. Danh sách lịch đọc bằng chứng đã lưu; trang phòng dùng polling hiện có để cập nhật sớm khi bác sĩ kết nối.

Join kiểm tra lại policy sau khi chờ khóa User và đối soát tài khoản, trước khi tạo phòng, sau khi tạo phòng và sát lúc cấp token. Nếu thời gian chờ khóa đi qua mốc mở phòng thì yêu cầu tiếp tục dựa trên thời gian mới. Thứ tự khóa giữ nguyên **Appointment → Users theo ID ổn định**. Tạo log dùng flush và giữ các khóa tới hết đối soát cuối, tạo token và commit; không có khoảng nhả khóa để đổi bác sĩ hoặc đổi revision rồi cấp token dựa trên dữ liệu cũ. Log và cờ cấp token được commit trước khi phản hồi cho trình duyệt.

## Quá giờ và cuộc gọi đang diễn ra

Hạn tham gia vẫn là giờ khám cộng thời lượng và `APPOINTMENT_GRACE_MINUTES`. Chính sách xác nhận vắng mặt và điều kiện bằng chứng tham gia vẫn được giữ. Sau hạn, chỉ phiên ongoing chưa bị thu hồi có bệnh nhân đã được backend xác minh tham gia, cùng revision và cùng hai người tham gia hiện tại, mới cho phép kết nối lại. Phòng đã kết thúc hoặc hết hạn không được tạo lại sau hạn.

Mốc 10 phút chỉ kiểm soát xin token/tham gia. Nó không tự ngắt một cuộc gọi đang kết nối khi đồng hồ thay đổi hoặc khi đi qua hạn tham gia.
