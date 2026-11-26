# Thay đổi đặt lịch và vào phòng phục vụ demo

Ngày cập nhật: 28/10/2026.

Tài liệu bàn giao cho team về ba thay đổi: bác sĩ vào phòng sớm, bệnh nhân vào khi gần giờ hoặc khi bác sĩ đã mở phòng, và giảm thời gian đặt lịch tối thiểu xuống 5 phút.

## 1. Hành vi mới

### Bác sĩ vào phòng

- Trước đây: bác sĩ và bệnh nhân đều phải đợi đến 10 phút trước giờ khám.
- Hiện tại: bác sĩ đang phụ trách được vào phòng sớm khi lịch đã xác nhận (`confirmed`), không cần đợi mốc 10 phút.
- Các kiểm tra tài khoản, phân quyền và hạn tham gia vẫn áp dụng. Bác sĩ khác hoặc bác sĩ đã được thay thế không được vào lịch này.

### Bệnh nhân vào phòng

Bệnh nhân của lịch đã xác nhận được vào khi đáp ứng một trong hai điều kiện:

1. Đã đến mốc 10 phút trước giờ khám; không bắt buộc bác sĩ phải có mặt trước.
2. Chưa đến mốc trên nhưng backend đã xác minh bác sĩ phụ trách thực sự kết nối LiveKit để mở phiên hiện tại.

Ví dụ lịch lúc 15:00:

- Lúc 14:00, bác sĩ có thể vào phòng.
- Nếu bác sĩ chưa vào, bệnh nhân phải đợi đến 14:50.
- Nếu bác sĩ kết nối vào phòng lúc 14:10, bệnh nhân có thể vào sớm sau khi backend ghi nhận việc mở phòng.

Chỉ mở URL cuộc gọi hoặc xin token chưa được coi là đã mở phòng. Bằng chứng của phiên đã kết thúc, đã thu hồi, khác bác sĩ/bệnh nhân hoặc khác phiên bản lịch không mở sớm cho lịch hiện tại. Nếu phòng cũ hết hạn, bệnh nhân không được tự tạo phòng thay thế trước mốc 10 phút.

Khi đã có biên nhận webhook hợp lệ, bác sĩ mất kết nối tạm thời không xóa bằng chứng mở của phiên còn hiệu lực. Khi kết thúc/thu hồi/hết hạn phiên, bằng chứng đó không được dùng cho phiên thay thế. Nếu webhook chưa được lưu và bác sĩ đã rời phòng, bệnh nhân chưa có bằng chứng để vào sớm.

### Đặt lịch trước ít nhất 5 phút

- Trước đây: giờ khám phải cách thời gian máy chủ ít nhất 60 phút.
- Hiện tại: giảm còn **5 phút**, áp dụng cả API đọc ngày/bác sĩ/giờ trống và API tạo lịch.
- Backend kiểm tra lại sau khi đợi khóa dữ liệu và trước khi commit; frontend đã đổi nhãn và hướng dẫn thành 5 phút.
- Ví dụ lúc máy chủ là 09:00, slot lúc 09:05 đủ điều kiện về thời gian; slot lúc 09:04:59 bị chặn. Thời gian tiếp tục trôi khi gửi yêu cầu nên slot sát ranh giới có thể hết hạn trước khi lưu.
- Vẫn phải chọn slot trống có sẵn của bác sĩ. Thay đổi này không tạo slot tùy ý sau đúng 5 phút; lịch trực mặc định vẫn chia slot 30 phút.

## 2. Không thay đổi cấu trúc DB, không cần migration mới

Theo yêu cầu cập nhật, đã bỏ cột và file migration mới từng được đề xuất. Model `VideoCallLog` và luồng nhận webhook giữ nguyên schema hiện có. Alembic head của code hiện tại là `v0f1a2b3c4d5`.

Điều kiện **“bác sĩ đã vào mở phòng thì bệnh nhân được vào sớm”** được xác minh bằng dữ liệu sẵn có:

- Bảng `livekit_events` vốn đã lưu biên nhận webhook được xác thực chữ ký.
- Backend đọc sự kiện `participant_joined` hoặc `track_published`, đúng `call_log_id` và identity `doctor:<id>` của phiên.
- Khi xét quyền, phiên phải chưa đóng/thu hồi và khớp bác sĩ, bệnh nhân, `schedule_revision` của lịch hiện tại.
- Khi webhook trễ, GET trạng thái phòng/POST join kiểm tra bác sĩ đang hiện diện trong LiveKit. Fallback chỉ đọc và không ghi bằng chứng mới vào DB.

Tạo phòng, tạo log hoặc cấp token chưa chứng minh bác sĩ đã kết nối thành công. Vì vậy không dùng `started_at` hay sự tồn tại của phòng để tự mở quyền cho bệnh nhân.

### Ảnh hưởng tới ba tính năng

- Bác sĩ vào sớm: giữ nguyên.
- Đặt lịch trước ít nhất 5 phút: giữ nguyên; đây là thay đổi hằng số và nhãn giao diện.
- Bệnh nhân vào sớm khi bác sĩ đã mở: giữ bằng chứng webhook có sẵn hoặc kiểm tra hiện diện trực tiếp.
- Nếu webhook chưa được lưu và bác sĩ đã rời phòng, backend chưa thể chứng minh việc mở phòng. Bệnh nhân cần đợi bác sĩ vào lại, webhook hợp lệ tới hoặc đến mốc trước 10 phút.
- Danh sách lịch chỉ đọc biên nhận đã lưu; khi chỉ dùng fallback trực tiếp, trang phòng có thể cho vào trước khi danh sách lịch cập nhật tương ứng.

Không cần thêm bảng/cột, tạo lại DB hoặc xóa volume. Webhook vẫn lưu biên nhận theo luồng cũ của dự án; yêu cầu này chỉ loại bỏ thay đổi schema mới. Tác vụ chưa từng áp dụng migration mới lên DB ứng dụng nên không có thao tác downgrade DB ứng dụng trong lần sửa này.

## 3. Các file liên quan

Backend, tính từ `tele/backend/`:

- `app/core/booking_policy.py`: đổi `BOOKING_MIN_LEAD_MINUTES` từ 60 thành 5.
- `app/services/appointment_booking.py`: thông báo lỗi lấy cùng hằng số mốc đặt lịch.
- `app/services/appointment_attendance.py`: policy theo vai trò, kiểm tra phiên hiện tại, đọc biên nhận có sẵn và xác minh bác sĩ qua LiveKit.
- `app/services/appointment_metadata.py`: trả quyền vào phòng tương ứng cho danh sách/chi tiết lịch.
- `app/services/video_service.py`: áp dụng policy trước cấp token, đối soát khi webhook trễ và xử lý phòng mở sớm đã hết hạn.

Frontend, tính từ `tele/frontend/`:

- `apps/patient-app/src/pages/BookAppointmentPage.tsx`: nhãn/hướng dẫn đặt lịch trước 5 phút.
- `packages/ui/src/RoomJoinNotice.tsx`: giải thích bệnh nhân có thể vào sớm khi bác sĩ đã mở phòng.

Kiểm thử backend được cập nhật trong `test_booking_availability.py`, `test_selected_doctor_booking.py`, `test_call_join_window.py`, `test_livekit_events.py`. Tài liệu nghiệp vụ được cập nhật tại `tele/backend/booking-availability.md`, `booking-create.md`, `call-join-window.md`.

Danh sách này mô tả phạm vi thay đổi của tác vụ; working tree còn có các thay đổi khác có sẵn, không nên gom tất cả vào cùng commit.

## 4. Những nghiệp vụ giữ nguyên

- Chỉ lịch `confirmed` và tài khoản có quyền mới được tham gia.
- Mốc đổi bác sĩ trước 30 phút và mốc đổi giờ trước 60 phút là các nghiệp vụ riêng, không đổi thành 5 phút.
- Hạn tham gia vẫn tính từ giờ khám + thời lượng + `APPOINTMENT_GRACE_MINUTES`. Mở sớm không tự gia hạn lịch; sau hạn chỉ cho reconnect phiên hiện tại đã xác minh bệnh nhân tham gia theo policy sẵn có.
- Lưu hoàn tất ca không đồng nghĩa kết thúc video.
- Không đổi endpoint/payload, query key hoặc tần suất polling. `join_opens_at` vẫn là mốc trước 10 phút; frontend phải dùng `can_join` và `join_too_early` do server trả để quyết định cho vào.
- Danh sách lịch đọc bằng chứng đã lưu và cập nhật theo chu kỳ hiện có. Trang phòng chờ làm mới khoảng 4 giây, nên nút của bệnh nhân có thể mở sau một chu kỳ cập nhật.

## 5. Cập nhật môi trường của team

**Trạng thái khi bàn giao:** đã sửa source; phần bổ sung schema đã gỡ, không cần migration mới cho ba tính năng này. Chưa rebuild/recreate stack đang chạy và chưa commit.

### Nếu chạy Docker Compose

Các lệnh dưới đây để team thực hiện, chưa được chạy trong tác vụ này. Chạy tại thư mục `tele/`, với các service hạ tầng hiện có đang hoạt động:

```sh
docker compose up -d --build backend webhook-worker patient-app doctor-admin-app
```

Lệnh này dùng code mới và giữ các service hạ tầng hiện có. DB cần có schema nền của dự án, bao gồm bảng `livekit_events` đã có từ trước; thay đổi hiện tại không bổ sung migration nào. Chỉ restart container cũ sẽ không đưa source mới vào image, vì backend/frontend hiện không mount source từ host.

`backend/entrypoint.sh` trong working tree hiện tại vẫn có cơ chế chạy Alembic chung trước khi mở API. Đây là cấu hình có sẵn trong working tree, không phải migration mới của tính năng demo.

### Nếu chạy backend trực tiếp

Khởi động lại backend/worker từ source mới với cấu hình hiện có. Không cần chạy migration bổ sung cho thay đổi này. Frontend cần build hoặc khởi động lại theo cách chạy local của team để nhận nhãn/thông báo mới.

## 6. Kết quả kiểm tra và checklist demo

Kết quả kiểm thử bản không thay đổi schema:

- Backend: **75 đạt, 2 bỏ qua, 51 subtest đạt** trong một lượt; gồm cửa sổ vào phòng, webhook, schema cũ, API lịch trống và attendance policy.
- Có kiểm tra bệnh nhân vào sớm từ biên nhận có sẵn, fallback hiện diện chỉ đọc, webhook thiếu/bác sĩ vắng, identity sai, phiên hết hạn và các ranh giới thời gian.
- Test schema xác minh bảng log không có cột mới và tính năng vẫn đọc được biên nhận doctor trong bảng sự kiện đã có.
- `alembic heads` có một head `v0f1a2b3c4d5`; model log và service nhận webhook không có thay đổi so với trước tác vụ. `git diff --check` đạt.
- SDK đặt lịch/phòng gọi 9/9 và typecheck, lint, production build cả hai frontend đã đạt ở lượt sửa trước; frontend không đổi thêm trong lần bỏ migration. Build staff còn cảnh báo chunk lớn hơn 500 kB.
- Chưa kiểm chứng RTC/camera/microphone thật, viewport trình duyệt hoặc SMTP/hộp thư thật. Hai test cần LiveKit thật được bỏ qua do chưa cấu hình môi trường tương ứng.

Team kiểm tra sau khi cập nhật môi trường:

1. Tạo lịch đã xác nhận cách hiện tại hơn 10 phút; bác sĩ vào được ngay, bệnh nhân chưa vào được.
2. Bác sĩ kết nối thành công; bệnh nhân được vào sớm sau khi trạng thái cập nhật.
3. Bác sĩ chưa vào; bệnh nhân vẫn vào được từ đúng mốc trước 10 phút.
4. Bác sĩ khác, phiên đã kết thúc hoặc revision cũ không mở sớm cho lịch hiện tại.
5. Slot cách hiện tại dưới 5 phút bị chặn; slot đủ thời gian còn trống có thể đặt, không tự đổi sang bác sĩ khác.
6. Kết thúc phiên mở sớm rồi thử lại bằng tài khoản bệnh nhân trước mốc 10 phút: không dùng phiên cũ để mở phòng mới.

## 7. Ghi chú về email

Tác vụ này kiểm tra code gửi thông báo, chưa triển khai email lịch khám mới:

- dentAI có luồng OTP email cho đăng ký tài khoản/đặt lại mật khẩu.
- Đặt lịch có thông báo DB/WebSocket/FCM cho bệnh nhân, bác sĩ và lễ tân hợp lệ; chưa có email xác nhận đặt lịch.
- Chưa thấy luồng gửi email nhắc gần giờ gọi hoặc email kết thúc cuộc gọi/hoàn tất ca cho hai phía.

Chi tiết context và prompt gợi ý triển khai email: [`CONTEXT_DAT_LICH_PHONG_KHAM_EMAIL.md`](CONTEXT_DAT_LICH_PHONG_KHAM_EMAIL.md).
