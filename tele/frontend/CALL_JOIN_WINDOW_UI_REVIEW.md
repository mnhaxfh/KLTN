# Cửa sổ tham gia phòng tư vấn — hạng mục 6

Nhánh `feature/mo-phong-goi-truoc-gio-kham`, kế thừa giờ khám, xử lý quá giờ/vắng mặt và lễ tân đổi bác sĩ.

## Hành vi giao diện

- Bệnh nhân và bác sĩ thấy thông báo **Phòng mở từ [giờ Việt Nam] (GMT+7), 10 phút trước giờ khám** khi máy chủ trả `join_too_early`.
- Thông báo dùng `RoomJoinNotice`/PrimeReact Message trong `@app/ui`, được dùng bởi `AppointmentAttendance` tại thẻ lịch, chi tiết lịch và `CallStage` của cả hai URL gọi trực tiếp.
- Nút vào phòng ở thẻ/chi tiết lịch đang chờ mở bị vô hiệu hóa. Lễ tân giữ quyền thao tác lịch hiện có và không có nút tham gia cuộc gọi.
- Trang gọi chỉ cho xin quyền camera/microphone và tham gia sau khi tải thành công lịch hẹn và nhận `can_join` từ trạng thái phòng. Hai hook cũng kiểm tra quyền này trước thao tác media/tham gia; không tự xin quyền hoặc tự tham gia.
- Khi bấm tham gia, POST lấy quyền vào phòng phải thành công trước khi tạo local tracks hoặc kết nối LiveKit. Lỗi 409 khóa ngay dữ liệu phòng vừa bị từ chối, tải lại trạng thái phòng, lịch hiện tại và danh sách lịch; dữ liệu cũ trong cache không mở lại nút khi GET mới còn đang chờ.
- Nếu chính sách chuyển sang khóa trong lúc lời nhắc quyền camera/microphone đang chờ, stream trả về bị dừng. Media đang chờ tham gia cũng được dọn khi quyền vào phòng mất hiệu lực; trạng thái phòng và lịch phải cùng revision trước khi cho tham gia.
- Trạng thái quá giờ, chưa xác nhận, vắng mặt và quyền tiếp tục phiên tư vấn do máy chủ quyết định. Thay đổi chính sách giờ không tự ngắt cuộc gọi đang kết nối hoặc đang reconnect.

## Làm mới tại giờ mở

`observeJoinWindow` ghi `receivedAt = performance.now()` sau khi nhận xong GET. `useJoinWindowRefresh` dùng `join_opens_at`, `server_time` và thời gian đơn điệu đã trôi từ mốc nhận phản hồi, cộng đệm 50 ms, để đặt một lần tải lại gần mốc mở sớm nhất trong kết quả. Cách này không tính thời gian chờ mạng thành thời gian đã trôi kể từ `server_time`. Thời gian thiết bị không cấp quyền vào phòng; chỉ kết quả `can_join` mới từ máy chủ mở nút.

Mỗi mốc mở chỉ kích hoạt một lần tải lại từ bộ hẹn giờ để tránh vòng lặp ở sát ranh giới. Poll hiện có (30 giây cho danh sách, 4 giây khi phòng đang chờ hoặc lỗi) là dự phòng nếu phản hồi vẫn đến trước mốc mở. Không thêm bộ đếm cập nhật mỗi giây hoặc cơ chế làm mất focus khi tải lại. Quan sát attendance khi đang gọi được giữ nguyên.

SDK bổ sung `join_opens_at`, `join_too_early` cho `AppointmentOut`; export `RoomStatus` với dữ liệu giờ mở, giờ máy chủ, hạn attendance và revision. GET phòng và danh sách lịch hỗ trợ `AbortSignal` để query có thể hủy khi đổi ngữ cảnh.

## Kiểm tra đã thực hiện

### Kiểm tra tự động và bản dựng

- 31 kiểm thử backend mới cho cửa sổ tham gia đạt.
- 23 kiểm thử SDK đạt.
- TypeScript: `pnpm --filter patient-app exec tsc -b` và `pnpm --filter doctor-admin-app exec tsc -b` đạt.
- Lint: `pnpm --filter patient-app run lint` và `pnpm --filter doctor-admin-app run lint` đạt, không có cảnh báo/lỗi được báo ở lần chạy này.
- Production build cả hai ứng dụng đạt với `VITE_API_BASE_URL=http://127.0.0.1:18056/api/v1`, `VITE_WS_BASE_URL=ws://127.0.0.1:18056`, `VITE_DENTAI_WEB_URL=http://127.0.0.1:3036`.
- `git diff --check` đạt.

Lượt hồi quy liên quan chạy 126 kiểm thử: 124 đạt ở lần đầu, 2 lỗi thuộc đồng hồ fixture và mock chạy đồng thời đã được sửa. Sau đó, nhóm `account_state` liên quan chạy lại đạt 23/23, không bỏ qua. Đây là kết quả từng lượt; không khẳng định toàn bộ bộ kiểm thử đã xanh trong một lần chạy.

### Trình duyệt với API thật và phản hồi có kiểm soát

- Cả bệnh nhân và bác sĩ mở trực tiếp phòng trước giờ mở: hiển thị giờ mở GMT+7, nút camera/tham gia bị khóa, không gọi `getUserMedia` và không gửi POST `/video/join`.
- Kiểm tra cả hai vai trò ở chiều rộng 390 px: không tràn ngang.
- Mock cho cả hai vai trò xác minh tải lại tại mốc mở, giữ focus và chờ `can_join` mới từ máy chủ. Dịch `Date.now()` tiến 3 ngày không tự cấp quyền tham gia.
- Khi lời nhắc quyền đang chờ và chính sách chuyển sang khóa, track giả lập trả về bị dừng đúng 1 lần.
- Khi POST tham gia trả 409 và GET làm mới còn đang chờ, cache cũ không mở lại nút; không tạo media mới hoặc kết nối RTC mới.

Các kiểm tra trình duyệt trên đã phát hiện hai trường hợp media đang chờ quyền và cache còn giữ quyền cũ sau 409. Bốn file hook/trang gọi của hai ứng dụng đã được sửa. Lượt trình duyệt cuối trên bản dựng sau tinh chỉnh bộ hẹn giờ đạt cho cả hai vai trò: GET làm mới sau khoảng 2,3 giây với mốc mở giả lập 2,2 giây, giữ focus, dừng track đang chờ khi mất quyền, khóa sau 409 và không khởi tạo media hoặc RTC mới. TypeScript, lint và bản dựng cuối của hai ứng dụng đều đạt.

### HTTP và LiveKit thật local

Script kiểm tra chạy trong container Tele với Python RTC SDK, kết nối LiveKit local có `auto_create: false`. **29/29 kiểm tra đạt, tiến trình exit 0**; chỉ dùng hai lịch fixture riêng của hạng mục 6.

- Trước giờ mở, GET trả `can_join: false`, `join_too_early: true`, giờ mở và giờ máy chủ cho cả bệnh nhân/bác sĩ. POST tham gia trả 409 cho cả hai; số `VideoCallLog` của lịch này bằng 0 trước và sau kiểm tra.
- Trong cửa sổ mở, POST của hai vai trò trả JWT giới hạn đúng cùng một phòng. Hai participant RTC kết nối thật và nhận audio/video giả lập hai chiều.
- GET trạng thái phòng quan sát được bệnh nhân thật trong LiveKit và lưu `patient_joined_at`; việc cấp JWT riêng lẻ không được dùng làm bằng chứng tham gia.
- Sau khi có bằng chứng tham gia, chỉ giờ của fixture đang mở được chuyển về trước thời điểm kiểm tra 2 giờ. Phiên ongoing vẫn cho tham gia sau hạn attendance; bệnh nhân ngắt rồi lấy JWT mới, kết nối lại đúng phòng cũ và nhận media thành công.
- Bác sĩ kết thúc phiên thành công. Sau đó GET trả `ended`, `can_join: false`, POST tham gia trả 409 cho cả hai vai trò. DB giữ đúng một log đã tham gia và kết thúc với lý do `completed`, không tạo phiên thay thế.

Media ở kiểm tra RTC là track tổng hợp; kiểm tra này không đánh giá camera/microphone vật lý hoặc chất lượng mạng thực tế. Script, fixture, kết quả JSON và các ảnh kiểm tra local được giữ trong thư mục ignored, không đưa vào Git.
