# Kiểm thử tổng hợp và dọn giao diện Tele

Feature `feature/primereact-tele-kiem-thu-tong-hop` nối tiếp hạng mục 7 tại
`SPECIALIZED_UI_REVIEW.md`, hoàn tất đợt chuyển giao diện Tele sang PrimeReact.

## Thay đổi

- Xóa 31 file trong `src` không còn được import từ điểm vào của hai ứng dụng,
  bốn file nằm nhầm trong thư mục `@` và cấu hình scaffold shadcn cũ. Các route
  đã ngừng sử dụng tiếp tục chuyển hướng theo `routePolicy.ts`.
- Bỏ 28 khai báo dependency trực tiếp không còn dùng tại hai app; thư viện chung
  vẫn giữ dependency của các export tương thích. API/backend chat, AI và quản trị
  không bị xóa cùng các màn hình cũ.
- Query bệnh án theo lịch hẹn, transcript và thông báo thêm danh tính vào key;
  không truy vấn khi chưa có tài khoản. Đổi tài khoản không dùng dữ liệu cache của
  người trước. WebSocket thông báo mở lại theo danh tính; frame và mã đóng 4401
  của token cũ không ảnh hưởng phiên mới. Gộp đăng ký socket lịch hẹn của staff
  vào hook thông báo để tránh mở hai kết nối cùng lúc.
- SSO lỗi tổng quát dùng `SsoStatus`. Component chung dùng styled Lara, Material
  Symbols, props/API ref chuẩn và utility Tailwind; bỏ `pt`/pass-through. Giữ DOM
  ref của Badge/Skeleton, vòng focus của Sidebar và vùng cuộn bệnh án A4.
- Nâng Axios từ bản khóa 1.19.0 lên 1.20.0; cập nhật bản vá gián tiếp
  `brace-expansion` 2.1.7, `source-map-js` 1.2.2 và `js-yaml` 4.3.2. Override
  chỉ áp dụng cho `js-yaml@4.3.1` do công cụ codegen khóa phiên bản này.
- Hồi quy phát hiện lưu PDF của bệnh án hoàn tất cũ có thể trả 500 khi timestamp
  tư vấn chưa được khởi tạo: autoflush làm `updated_at` hết hiệu lực, đọc thuộc
  tính gây `MissingGreenlet`. Backend nạp cột này bằng async trước khi tạo sự kiện
  outbox; có kiểm thử PostgreSQL cho lần lưu đầu, lần lưu tiếp và giữ mốc hoàn tất.

## Đối chiếu quy ước

- Theme/locale/provider ở nền tảng dùng chung; không sửa theme đã sinh.
- Link/sidebar desktop giữ khung điều hướng và Ripple; mobile dùng Sidebar.
  Menu tài khoản dùng Avatar/Menu, thông báo dùng Button/Badge/OverlayPanel.
- Trạng thái tải/lỗi/rỗng và thao tác dùng các component đã chuyển ở hạng mục
  1–7. File mẫu/CSV, video/audio, ảnh, iframe PDF và giấy HTML A4 tiếp tục là
  những phần tử chuyên biệt được phép giữ.
- Không mở lại các route ẩn, thêm quyền quản trị Tele hay thay luồng SSO/đăng xuất.
  Frontend guard không thay cho kiểm tra quyền ở backend.

## Ma trận kiểm thử local

| Role | Luồng đã kiểm tra |
| --- | --- |
| Quản trị viên | Đăng nhập dentAI, tổng quan, nhập tài khoản, mở lịch trực Tele, tải mẫu và nhập CSV vào lịch dùng chung; không vào form bệnh án bác sĩ |
| Bác sĩ | Tổng quan, SSO lịch hẹn/lịch làm việc, lịch đã được lễ tân xác nhận, bệnh án cuộn, transcript, tạo/upload PDF và cuộc gọi hai phía |
| Sinh viên | Đăng nhập, kho dữ liệu, lịch sử, hỏi đáp; API cấp vé Tele trả 403 |
| Bệnh nhân | Tổng quan, đặt lịch thật, lịch đã xác nhận, tải PDF có xác thực, cuộc gọi; route cũ chuyển hướng |
| Lễ tân | Tổng quan, SSO lịch trực chung/lịch tư vấn, xác nhận lịch bệnh nhân đặt; không vào lịch cá nhân bác sĩ |

Tài khoản, dữ liệu và kho MinIO đều thuộc môi trường demo local. Luồng đăng
nhập/SSO/API, đặt lịch/xác nhận, tải và upload PDF dùng backend thật. Kiểm thử
cache đổi A → B và frame WebSocket cũ dùng hook thật với adapter/socket có kiểm
soát; lỗi SSO 503 cũng được chèn tại trình duyệt.

Menu hồ sơ dẫn về dentAI, đăng xuất xóa phiên cả hai origin; desktop/mobile
375px không tràn ngang, drawer giữ vòng focus, Escape đóng và trả focus. Cuộc
gọi dùng LiveKit local thật với hai context độc lập, thiết bị camera/mic giả:
nhận video/audio hai phía, bật/tắt mic/camera, thu gọn hồ sơ và kết thúc nhả media.

## Các cổng kiểm tra kỹ thuật

- Build Web và Tele staff/patient đạt; lint hai ứng dụng Tele sạch.
- Dockerfile hai frontend cài bằng frozen lockfile và build đạt; Nginx phục vụ
  các route SPA/asset, proxy API riêng trả 401 khi thiếu Bearer.
- 19 kiểm thử CSV, 9 kiểm thử chọn ca trong cuộc gọi, 2 kiểm thử quyền lịch trực
  và 36 kiểm thử backend về PDF/outbox đạt.
- `pnpm audit` toàn bộ dependency Tele không còn cảnh báo tại lượt kiểm tra
  15/10/2026. Đây là kết quả của phiên bản lockfile và cơ sở advisory tại thời điểm
  kiểm tra, không phải xác nhận mọi loại lỗi bảo mật của hệ thống.
- Đồ thị import từ `main.tsx` không còn import nội bộ thiếu hoặc file `src`
  không được sử dụng trong hai app; không dùng kết quả này để xóa export package.

## Phạm vi chưa xác nhận ở hạng mục này

Vite vẫn cảnh báo bundle lớn; kế hoạch làm riêng, chưa thực hiện, nằm tại
`PLAN_BUNDLE_OPTIMIZATION.md`. Không tái kiểm thử
toàn bộ nghiệp vụ dentAI, xử lý AI/GPU/CBCT, SMTP, tải file nặng qua proxy public
hoặc cuộc gọi Internet/NAT/mất mạng. Môi trường local dùng frontend production
build nhưng Django chạy chế độ kiểm thử, không phải cấu hình server production.

Ảnh, fixture, log, tài khoản và báo cáo chi tiết chỉ lưu local. Báo cáo này không
phải hướng dẫn triển khai; sau merge cần pull và kiểm thử bản dev cuối trước khi
đưa sang main/server.
