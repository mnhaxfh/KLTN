# Xử lý lịch hẹn quá giờ và vắng mặt

## Quy tắc

- Hạn tham gia = giờ hẹn + thời lượng + `APPOINTMENT_GRACE_MINUTES` (mặc định 10 phút, từ 0 đến 240).
- Đến hạn, lịch đã xác nhận xuất hiện trong **Quá giờ cần xử lý**. Hệ thống không tự đổi trạng thái.
- Bác sĩ phụ trách hoặc lễ tân chọn **Ghi nhận vắng mặt**, nhập lý do tối đa 500 ký tự rồi xác nhận. Bệnh nhân và quản trị viên không dùng API này để xác nhận thay.
- Lịch chưa xác nhận mà quá hạn phải đổi sang khung giờ mới trước khi xác nhận; không tính bệnh nhân vắng mặt.
- Không cho mở phiên gọi mới sau hạn. Phiên đã ghi nhận bệnh nhân tham gia được tiếp tục hoặc kết nối lại khi phòng còn tồn tại. Hệ thống không tự ngắt cuộc gọi vì quá giờ.
- Token tham gia của phiên chưa có bệnh nhân hết hạn chậm nhất tại hạn tham gia; không kéo dài thêm 2 phút chỉ vì token vừa được cấp. LiveKit phải giữ `room.auto_create: false` theo cấu hình triển khai hiện có.
- Backend kiểm tra người tham gia bằng API LiveKit. Cấp token không được coi là đã tham gia. Khi chưa kiểm tra/đóng được phòng chờ, thao tác vắng mặt thất bại và không lưu trạng thái thành công.
- Không ghi nhận vắng mặt nếu đã có bằng chứng bệnh nhân tham gia hoặc có chẩn đoán/đơn thuốc/kết quả tư vấn của bác sĩ. Dữ liệu AI đính kèm trước khám không được coi là đã khám.
- Khi kiểm tra LiveKit thấy bệnh nhân đã tham gia, backend lưu bằng chứng đó trước khi từ chối thao tác vắng mặt. Bệnh nhân rời phòng sau đó không làm mất bằng chứng đã lưu.
- Webhook có chữ ký của LiveKit cũng ghi bằng chứng khi bệnh nhân tham gia hoặc publish track. Việc đóng tab, lỗi polling hoặc sự kiện đến muộn không xóa bằng chứng đã lưu.
- Nếu đã yêu cầu cấp token cho bệnh nhân nhưng chưa xác minh được việc tham gia, tạm khóa ghi vắng và hiển thị **Chưa đủ dữ liệu xác minh**. Kể cả phòng đã đóng hoặc đang trống, không suy diễn là bệnh nhân chưa từng tham gia. Lễ tân có thể đối soát, đổi lịch hoặc hủy theo luồng có sẵn; không có nút bỏ qua kiểm tra này.
- Mỗi lần đổi lịch thành công tăng `schedule_revision`. Bằng chứng tham gia và phòng gọi chỉ áp dụng cho lần hẹn tương ứng; phiên cũ được giữ trong lịch sử và phòng cũ được bộ giám sát đóng, kể cả khi không đổi bác sĩ. Chỉ cấp phiên gọi mới sau khi đã đóng phòng của lần hẹn cũ; nếu LiveKit lỗi thì tiếp tục chặn và thử thu hồi lại.
- Đã hủy, vắng mặt và hoàn thành là các trạng thái riêng. Lịch vắng mặt có thể được lễ tân đổi lịch hoặc hủy theo luồng hiện có; lịch sử xác nhận vẫn được giữ.
- Giữ nguyên ca bệnh, ảnh, kết quả AI và bệnh án khi ghi nhận vắng mặt. Không mở lại khung giờ cũ đã qua.

## Giao diện

| Vai trò | Thay đổi |
| --- | --- |
| Bệnh nhân | Tab **Vắng mặt**, thông báo quá giờ, lý do/lịch sử xác nhận và hướng dẫn liên hệ lễ tân hoặc đặt lịch mới. |
| Bác sĩ | Tab **Đã hủy**, **Vắng mặt**, **Quá giờ cần xử lý**; xác nhận vắng mặt cho lịch của mình. |
| Lễ tân | Bộ lọc **Quá giờ cần xử lý**, thao tác xác nhận có lý do; lịch sử tại chi tiết lịch hẹn; đổi lịch cho lịch vắng mặt. |

Danh sách làm mới định kỳ 30 giây. Backend luôn kiểm tra lại quyền và thời hạn khi thao tác, kể cả giao diện chưa kịp làm mới.

## Lưu trữ và đồng bộ

`appointments.no_show_history` lưu từng lần xác nhận: giờ ghi nhận, giờ hẹn lúc xác nhận, ID/vai trò người thao tác và lý do. `video_call_logs.patient_joined_at` lưu thời điểm backend quan sát bệnh nhân trong phòng LiveKit. Hai trường được thêm bằng migration `m1c2d3e4f5a6`; không đổi trạng thái lịch cũ và không suy diễn việc tham gia từ log cấp token cũ.

Migration tiếp theo `n2d3e4f5a6b7` thêm `schedule_revision` cho lịch hẹn và log cuộc gọi. Dữ liệu hiện có bắt đầu ở phiên bản 0; từ thời điểm áp dụng, mỗi lần đổi lịch tăng phiên bản và phiên gọi mới lưu cùng phiên bản đó. Lịch sử vắng mặt mới cũng ghi phiên bản; lịch sử cũ vẫn đọc được. Migration không suy diễn các lần đổi lịch trước đây và không viết lại bằng chứng cũ.

Migration `o3e4f5a6b7c8` thêm `livekit_events` và `video_call_logs.patient_token_issued`. Backend lưu dấu có thể đã cấp token **trước** khi trả JWT; sự cố sau commit vẫn được coi là chưa xác minh. Phiên mới chỉ có bác sĩ chờ có giá trị `false`; phiên có thể đã cấp token bệnh nhân là `true`; phiên cũ không rõ là `NULL` và cũng không được suy diễn là chưa tham gia. Không có phòng gọi nào thì vẫn có thể ghi vắng sau hạn theo quyền và quy tắc thông thường.

Endpoint `POST /api/v1/video/livekit-webhook` kiểm tra chữ ký JWT và SHA-256 của raw body bằng SDK LiveKit. Biên nhận và bằng chứng được commit cùng giao dịch trước khi trả 200; lỗi DB trả 500 để LiveKit gửi lại. Trùng event ID và nội dung được ACK idempotent; trùng ID khác nội dung trả 409. Chỉ identity bệnh nhân thuộc đúng phòng/phiên gốc được ghi nhận; sự kiện của phòng cũ không chuyển trạng thái hoặc ghi nhầm vào lần hẹn mới. Không lưu raw body, Authorization hay tên/metadata lâm sàng trong biên nhận.

Theo [tài liệu LiveKit](https://docs.livekit.io/intro/basics/rooms-participants-tracks/webhooks-events/), webhook có retry nhưng không bảo đảm giao đủ. Vì vậy thiếu webhook, nhận `room_finished` hoặc chờ thêm một khoảng thời gian đều không tự mở khóa ghi vắng cho phiên đã có thể cấp token bệnh nhân. Polling vẫn hỗ trợ quan sát phòng hiện tại, nhưng không còn là nguồn bằng chứng duy nhất.

Trạng thái, lịch sử, hai thông báo cho bệnh nhân/bác sĩ và sự kiện `appointment.updated` được lưu trong cùng giao dịch. Worker webhook hiện có tiếp tục đồng bộ trạng thái sang dentAI, retry và chống trùng. Lỗi phát thông báo realtime sau commit không làm mất thông báo đã lưu hoặc trả lỗi khiến người dùng xác nhận lại.

## Triển khai

1. Sao lưu PostgreSQL Tele theo quy trình triển khai hiện có.
2. Chạy `alembic upgrade head` trong môi trường backend Tele trước khi khởi động backend/worker bằng mã mới; kiểm tra `alembic current` là `o3e4f5a6b7c8`.
3. Có thể đặt `APPOINTMENT_GRACE_MINUTES=10` trong `tele/.env`; Compose truyền biến qua `env_file`. Đổi biến này cần tạo lại backend, không cần sửa frontend.
4. Build lại hai ứng dụng Tele và kiểm thử SSO, danh sách, xác nhận vắng mặt, đổi lịch và cuộc gọi hai phía.
5. Bổ sung `webhook` vào file cấu hình LiveKit đang dùng rồi tạo lại/restart LiveKit. Dùng đúng key đã có trong `keys` và `LIVEKIT_API_KEY`; giữ nguyên secret và các cấu hình RTC đang hoạt động. Với Compose trong repo:

```yaml
webhook:
  api_key: <key-đang-dùng-trong-keys>
  urls:
    - http://backend:8000/api/v1/video/livekit-webhook
```

URL trên đi nội bộ từ container LiveKit tới backend; không cần mở thêm port Internet. Nếu dùng network/port khác thì đổi URL theo cấu hình thực tế. Không ghi đè file LiveKit production bằng file mẫu chứa placeholder. Chỉ bật webhook sau khi backend mới và migration đã sẵn sàng; khi có sự kiện thật, kiểm tra biên nhận trong `livekit_events` và `patient_joined_at` của đúng phòng, đồng thời không có lỗi 401/5xx trên đường callback.

Khi quay lui, ưu tiên giữ các cột bổ sung. Downgrade `n2d3e4f5a6b7` bị chặn khi đã phát sinh đổi lịch có phiên bản lớn hơn 0; downgrade `m1c2d3e4f5a6` bị chặn nếu đã có lịch sử vắng mặt. Phải sao lưu và đối soát trước khi quay lui schema; mã cũ không hiểu phiên bản lần hẹn nên không bảo đảm hai lỗi đã sửa tiếp tục được chặn.

Downgrade `o3e4f5a6b7c8` bị chặn khi đã có biên nhận webhook hoặc dấu cấp token bệnh nhân. Mã cũ không bảo đảm quy tắc chặn ghi vắng khi chưa xác minh, kể cả khi giữ các cột bổ sung.

## Kiểm thử

Trong môi trường PostgreSQL kiểm thử, đặt `ACCOUNT_LOCK_TEST_DATABASE_URL` rồi chạy:

```console
python -m unittest tests.test_appointment_attendance -v
python -m unittest tests.test_livekit_events -v
python -m unittest tests.test_appointment_metadata tests.test_patient_cancel_appointment tests.test_webhook_outbox tests.test_account_state -q
```

Các test tạo schema tạm có tên ngẫu nhiên và xóa schema sau khi chạy. Không trỏ tới cơ sở dữ liệu production. Kiểm thử trình duyệt cần đối chiếu cả màn hình máy tính/điện thoại và thử bệnh nhân đang gọi, mất mạng rồi kết nối lại.

Ba kiểm thử LiveKit thật chỉ chạy khi có `LIVEKIT_ATTENDANCE_TEST_URL` trỏ tới LiveKit riêng với `room.auto_create: false` và đã cài RTC SDK Python `livekit` trong môi trường kiểm thử. Nếu thiếu biến này, unittest báo bỏ qua ba trường hợp này. Trong đó có trường hợp từ chối ghi vắng khi bệnh nhân đang trong phòng, ngắt kết nối rồi thử lại để xác nhận bằng chứng vẫn còn.

Hai bài webhook LiveKit thật dùng `LIVEKIT_EVENT_TEST_URL` tới một LiveKit riêng có callback `http://<container-backend-kiểm-thử>:18089/api/v1/video/livekit-webhook` và cùng key/secret với môi trường kiểm thử. Test mở HTTP listener tạm trên port nội bộ 18089, dùng schema ngẫu nhiên; không expose port này ra Internet. Bao phủ phiên có media thật nhưng không polling từ trình duyệt và trường hợp callback trả 503 rồi LiveKit retry sau khi cả hai bên đã rời phòng.
