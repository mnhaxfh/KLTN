# Giao diện cuộc gọi Tele dùng PrimeReact

## Phạm vi hạng mục 6

Feature `feature/primereact-tele-giao-dien-cuoc-goi`, kế thừa hạng mục 1–5.

| Giao diện | Thành phần |
| --- | --- |
| Video bác sĩ/bệnh nhân | CallStage chung: Card, Button, Tag qua Badge, Message và Skeleton |
| Điều khiển | Xin quyền, tham gia/thử lại, mic, camera, kết thúc, về lịch hẹn |
| Hồ sơ bác sĩ trong cuộc gọi | Card, Dropdown chọn ca, TabMenu hồ sơ/transcript, Textarea và Button |
| Xác nhận tóm tắt | Dialog chung; hủy, chèn cuối hoặc thay thế nội dung |
| Rời cuộc gọi có bản nhập chưa lưu | ConfirmDialog qua useUI().confirm() |
| Phiếu tư vấn A4 | Dialog và Button chung; giấy HTML phục vụ in/xuất PDF được giữ |

## Đối chiếu quy ước

- Dùng `@app/ui`, provider/theme/token/locale chung theo `UI_FOUNDATION.md`.
  Không thêm dependency, provider ở trang hoặc sửa theme đã sinh.
- Icon qua DentAiIcons. Trạng thái dùng Tag; lỗi dùng Message và thử lại.
  Nền video dùng token foreground; giấy và bảng màu dữ liệu lâm sàng giữ
  ngoại lệ hiển thị/in hiện có.
- Nút có vùng bấm tối thiểu 44px, nhãn tiếng Việt và trạng thái loading/disabled.
  Mic/camera có aria-pressed. Async đang xử lý chặn thao tác lặp và hiển thị lỗi.
- Card và Dropdown cho dữ liệu hồ sơ, TabMenu cho chuyển nội dung; không dùng
  bảng lazy vì dữ liệu API là mảng. Giữ chế độ chỉ đọc của hồ sơ cũ.
- Dialog quản lý portal, focus/Escape và khóa cuộn; đang lưu PDF không cho
  đóng. CSS in chỉ hiện giấy, mở hết vùng cuộn; không dùng CSS toàn cục để ẩn
  điều hướng mobile. HTML2Canvas/jsPDF và API upload hiện có được giữ.
- Mobile/tablet dùng bố cục xếp dọc, desktop đặt video/hồ sơ cạnh nhau. Nội
  dung hồ sơ/transcript có vùng cuộn riêng. Khung video đặt chiều rộng rõ ràng
  để min-height và aspect ratio không đẩy video nhỏ ra ngoài màn hình mobile.

## Hành vi được giữ và điều chỉnh

- Giữ backend API join/end/room, URL và token LiveKit do backend trả, cơ chế
  attach/detach track và thu hồi phiên. Camera/mic vẫn xin quyền trực tiếp
  từ sự kiện bấm, không thêm await trước getUserMedia.
- Hai hook nhận thêm Reconnecting/SignalReconnecting/Reconnected để hiển
  thị trạng thái kết nối lại, không tạo cơ chế reconnect riêng thay SDK.
- Lỗi kết nối có nút thử lại; lỗi quyền có hướng dẫn và xin lại quyền. Chưa
  tải thành công lịch hẹn/phòng thì không cho tham gia.
- Bỏ nút chia sẻ ảnh răng chưa có hành vi, nhãn LiveKit HD và lời khẳng định
  âm thanh rõ nét không dựa vào dữ liệu chất lượng.
- Giữ resolveCallClinicalView cho ca hiện tại; hồ sơ cũ không vay dữ liệu AI
  của ca hiện tại. Không chỉnh thuật toán AI hoặc quyền xem ảnh/bệnh án.
- Cache hồ sơ/transcript gắn tài khoản; trang cuộc gọi mount theo danh tính
  và appointment_id để bỏ state/ref/media của ca trước khi chuyển ca.
- Lưu kết luận chặn gửi lặp; refetch hồ sơ không ghi đè kết luận đang nhập.
  Tóm tắt vào ô có nội dung yêu cầu xác nhận, kể cả thử lại sau lỗi.
- Phiếu dùng tên bác sĩ của lịch hẹn; thiếu tên bệnh nhân không cho in/lưu
  như bản hoàn chỉnh. Upload PDF vẫn dùng API có xác thực.

## Kiểm thử local

Production build Web, Tele staff và Tele patient đạt. File sửa sạch lint;
còn warning cũ ở compat button, MedicalRecordDetailPage bác sĩ và ChatPage
bệnh nhân. Vite còn cảnh báo bundle lớn.

- 9 kiểm thử resolveCallClinicalView đạt, gồm AI gắn trước kết quả bác sĩ,
  tham chiếu opaque, hồ sơ cũ và quyền lựa chọn ca hiện tại.
- LiveKit thật 1.13.7 local với camera/mic giả lập: hai phía nhận video, audio
  element phát, bật/tắt mic/camera, ẩn/hiện hồ sơ, kết thúc đóng hai phía và
  nhả media. Không sửa SDP/candidate hoặc giả lập SDK ở lượt đạt cuối.
- Lỗi trạng thái phòng chặn join; thử lại được. Quyền bị từ chối rồi cấp lại,
  join 503 rồi thử lại LiveKit thật; lỗi join nhả media. Transcript rỗng có
  hướng dẫn. Mobile PiP nằm trong khung; 375/768/1440px không tràn ngang.
- Hồ sơ và 40 đoạn transcript thật; hồ sơ cũ chỉ đọc, bản nhập ca hiện tại
  giữ khi đổi ca; từ chối rời trang giữ nội dung.
- Tóm tắt dùng phản hồi AI mẫu có kiểm soát để kiểm tra hủy/chèn/thay thế;
  không gọi mô hình AI thật trong kiểm thử này.
- Lưu kết luận lỗi giữ bản nhập, thử lại bằng API thật. Phiếu dài cuộn, in
  chỉ chứa giấy, đóng bằng Escape. Tạo PDF, upload MinIO và tải qua backend
  thật đạt; file kiểm thử 437.750 byte có header PDF.

Ảnh, fixture, cấu hình local, binary LiveKit và báo cáo chi tiết chỉ ở local,
không đưa lên Git. Không thao tác server .31 hoặc dữ liệu thật.

## Phần tiếp tục

Chưa xác nhận cuộc gọi qua domain public/Wi-Fi lab/4G, mất mạng và phục hồi
thực tế hoặc Safari/iOS bằng thiết bị thật. Handler SDK kết nối lại đã được
đấu vào giao diện; các tình huống mạng dài cần kiểm thử ở môi trường triển khai.

Hai route riêng của bác sĩ `/doctor/patients/:patientId`, `/medical-records/:id`
và phần trình xem ảnh/MGI chuyên biệt trong DentAIResultPanel tiếp tục kiểm kê
ở hạng mục 7. Giấy A4 và video giữ dạng HTML/video chuyên biệt; không coi toàn
bộ Tele hoặc toàn bộ năm role đã hoàn tất chỉ từ kiểm thử hạng mục 6.
