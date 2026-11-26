# Quyền đọc bệnh án trong cuộc gọi

## Phạm vi

| Chủ thể / thời điểm | Quyền đọc |
| --- | --- |
| Bệnh nhân | Bệnh án của chính mình theo chính sách hiện hành. |
| Bác sĩ trước/sau cuộc gọi | Bệnh án do mình sở hữu hoặc thuộc lịch mình phụ trách còn hợp lệ. |
| Bác sĩ trong phiên khám | Thêm bệnh án trước đây của đúng bệnh nhân, kể cả bác sĩ khác lập; ảnh/PDF gắn hồ sơ dùng cùng điều kiện. |
| Lễ tân | Không được quyền đọc bệnh án mở rộng chỉ vì điều phối lịch. |
| Admin | Giữ chính sách hiện hành; tính năng này không bổ sung quyền quản trị lâm sàng. |

Phiên khám hợp lệ phải khớp lịch, hai người tham gia, phiên bản lịch và phiên
bảo mật; cả hai tài khoản hoạt động và đúng vai trò. Server đã ghi nhận bệnh
nhân tham gia, phiên có `started_at`, chưa kết thúc/thu hồi. Không cấp quyền
chỉ vì có lịch tương lai hoặc trình duyệt tự khai trạng thái đang gọi.

Lịch sử mở rộng gồm hồ sơ tạo trước lúc bắt đầu phiên, khác lịch hiện tại,
chưa xóa và có đúng ID bệnh nhân. Hồ sơ của lịch hiện tại được kiểm tra theo
quyền phụ trách. Nguồn: bệnh án Tele và các ca AI dentAI đã liên kết với danh
tính bệnh nhân. Tư liệu độc lập/kho dữ liệu, CBCT, hỏi đáp và ca không có liên
kết định danh bệnh nhân không tự trở thành bệnh án. Không ghép theo tên/email.

## Kết thúc và ghi hồ sơ

- Lưu kết luận/hoàn tất lịch không kết thúc media và không thu quyền đọc sớm.
- Quyền mở rộng hết ngay ở backend khi server đánh dấu ended/revoked, đổi
  người phụ trách, phiên bản lịch, phiên bảo mật hoặc khóa/đổi vai trò tài khoản.
- Reload hoặc reconnect tạm thời không ghi kết thúc; phiên còn hợp lệ vẫn đọc được.
- Webhook LiveKit có chữ ký `room_finished` đóng đúng phiên/phòng trong cùng
  giao dịch lưu biên nhận, thu quyền ảnh/PDF và giữ nguyên trạng thái lịch/kết luận.
  Sự kiện lặp hoặc đến muộn của phòng cũ không đóng phiên mới; lý do thu hồi bảo
  mật đã ghi được giữ nguyên. `participant_left` không tự kết thúc phiên.
- Quyền đọc mở rộng không cấp quyền cập nhật kết luận, tải PDF lên hoặc chia sẻ
  bệnh án cũ. Đường ghi kiểm tra riêng quyền sở hữu và phụ trách thông thường.
- API ảnh/PDF kiểm tra lại sau I/O. Backend từ chối request tiếp theo sau thu
  quyền; không thể thu hồi từ xa file người dùng đã tải về trước đó.

## API và giao diện

- `GET /medical-records/by-patient/{patient_id}?call_appointment_id=...` chỉ bổ
  sung lịch sử theo đúng phiên tương ứng; bỏ tham số giữ danh sách thông thường.
- `access_scope=call_history` và `access_call_id` đánh dấu phần đọc tạm. Chi tiết,
  ảnh MinIO, ảnh dentAI và ngữ cảnh lịch cũ dùng chung điều kiện quyền.
- Trạng thái phòng trả `history_access_call_id`. Trang bác sĩ cập nhật mỗi 4
  giây, kể cả tab nền; trình duyệt có thể trì hoãn timer khi bị hệ điều hành ngủ.
  Backend luôn là nơi quyết định quyền tại mỗi truy cập.
- Query lịch sử tách theo tài khoản/lịch/phiên, có AbortSignal và không giữ cache
  khi hết observer. Khi đổi/hết phiên: hủy request, dọn dữ liệu đọc tạm; đóng
  ảnh/PDF tương ứng và thu hồi Blob. Hồ sơ thông thường và kết luận đang nhập
  được giữ; không đổi DOM/ref/srcObject/track video.
- Trong cuộc gọi, đồng bộ ca AI theo external ID của bệnh nhân. Nguồn lỗi hoặc
  payload hỏng trả lỗi rõ ràng để thử lại, không coi là chưa có bệnh án. Kiểm tra
  lại quyền sau khi đồng bộ để tránh trả dữ liệu của phiên vừa kết thúc.
- Nhật ký lưu mã người thực hiện, bệnh nhân/hồ sơ/lịch và số hồ sơ; không lưu
  nội dung lâm sàng, token hoặc URL có thông tin xác thực.

Không có migration/dependency mới. Triển khai backend và frontend tương thích
cùng nhau; backend cũ không cấp cờ nên frontend mới chỉ hiện quyền thông thường.

## Kiểm thử

- PostgreSQL riêng: ba bác sĩ, hai bệnh nhân; nguồn/định danh, trước/trong/sau
  phiên, hoàn tất kết luận, bàn giao/khóa, đổi revision, ảnh/PDF và chống ghi chéo.
- Trình duyệt: PDF/ảnh đóng khi thu quyền, Blob bị thu hồi, reconnect/reload,
  giữ kết luận và video; hồi quy timeline/ảnh trên 375/768/1280 px.
- Kiểm thử giao diện dùng dữ liệu demo và transport LiveKit giả lập với
  MediaStream thật của trình duyệt; không thay cho nghiệm thu cuộc gọi qua
  mạng production hoặc chất lượng AI bằng model thật.
