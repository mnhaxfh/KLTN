# Nền tảng PrimeReact dùng chung cho Tele

## Phạm vi

Hai ứng dụng Tele đặt `AuthenticatedUIProvider` một lần tại gốc. Component chung
trong `@app/ui` dùng PrimeReact 10.9.9, cùng phiên bản với dentAI. Hạng mục này
chuẩn hóa nền tảng, component và khung giao diện. Hai trang quản lý lịch của lễ tân
đã chuyển theo `RECEPTION_UI_REVIEW.md`. Lịch hẹn/lịch làm việc bác sĩ và các
cửa sổ chi tiết, bệnh án, transcript chuyển theo `DOCTOR_UI_REVIEW.md`. Tổng quan,
đặt lịch, lịch khám và kết quả của bệnh nhân chuyển theo `PATIENT_UI_REVIEW.md`;
khung cuộc gọi hai phía và thao tác hồ sơ trong cuộc gọi chuyển theo
`CALL_UI_REVIEW.md`. Hồ sơ bệnh nhân, bệnh án riêng, trình xem ảnh/MGI và các
trang chờ duyệt/đăng nhập dự phòng chuyển theo `SPECIALIZED_UI_REVIEW.md`.
Kiểm thử tổng hợp năm role, dọn mã giao diện cũ và sửa hồi quy hoàn tất theo
`REGRESSION_UI_REVIEW.md` ở hạng mục 8.

## Theme và tiếng Việt

- Nguồn màu/font/bo góc: `web/frontend/src/styles/ui-tokens.json`.
- Nguồn tiếng Việt và nhãn ARIA của cả Web/Tele: `shared/ui/vi-locale.json`.
- `pnpm --filter @app/ui theme:build` sinh theme Lara được giới hạn trong
  `.app-ui`; `dev` và `build` của mỗi ứng dụng tự chạy lệnh này.
- CSS theo thứ tự `theme, base, primereact, components, utilities`; utility
  Tailwind đứng trên PrimeReact. Chỉnh nhỏ nằm trong `packages/ui/src/styles/prime.css`.
- Body có `.app-ui` để portal/hộp thoại dùng cùng theme, ngoài vùng cuộn của trang.
- Icon tiếp tục qua `DentAiIcons` và `DentAiIconProvider`, theo khung dentAI.

Không sửa CSS theme đã sinh, thêm provider ở từng trang hoặc nạp thêm theme khác.
Không dùng `pt`/pass-through hay `unstyled`; tùy chỉnh qua props chuẩn, ref DOM
và utility Tailwind trên `className`.

## Component

| Export của `@app/ui` | Thành phần PrimeReact |
| --- | --- |
| Button | Button; link `asChild` giữ thẻ điều hướng với Ripple (D4) |
| Input / Textarea | InputText / InputTextarea; giữ label, error, ARIA và DOM ref |
| Card và các phần bố cục | Card; Header/Title/Content/Footer giữ cấu trúc nội dung |
| Badge | Tag, giữ trạng thái nền nhạt và chấm màu |
| Dialog và các phần ghép | Dialog quản lý portal, mask, focus, Escape và khóa cuộn |
| Tabs và các phần ghép | TabView / TabPanel, hỗ trợ value và bàn phím |
| Skeleton / SkeletonText / SkeletonCard | Skeleton và các bố cục tải dữ liệu |
| NotificationBell | Button / Badge / OverlayPanel; dòng nội dung phức hợp giữ native button + Ripple (D6) |
| DentAiShell | Button / Sidebar / Tooltip; link điều hướng dùng Ripple (D4), nhóm sidebar dùng native button + Ripple (D5) |
| AccountMenu | Menu / Avatar / Tag; trigger tên và vai trò dùng native button + Ripple (D6) |
| SsoStatus | Message cho lỗi, Button cho liên kết thử lại, Skeleton cho trạng thái chờ |
| BreadCrumb | BreadCrumb cho tiêu đề đường dẫn của bác sĩ |
| TabMenu / Sidebar / A4Sheet | TabMenu lọc lịch; Sidebar qua AppointmentPanel; Dialog quản lý giấy A4 với vùng cuộn và CSS in riêng |
| Calendar / Dropdown / DataTable / Column / Paginator / Tag / Avatar / Message | Export PrimeReact dùng cùng provider và theme; API trả mảng thì phân trang tại client |
| RadioButton / ProgressBar | Chọn nội dung tư vấn và hiển thị chỉ báo AI hiện có trong trang đặt lịch |
| CallStage | Card, Tag, Button, Message và Skeleton cho khung video và điều khiển hai phía; phần tử video vẫn do LiveKit gắn track |

Wrapper `components/ui/button` cũ không còn nơi sử dụng và đã được xóa.
`CompatButton` vẫn được export tại package chung để giữ tương thích; các variant
`default/destructive/secondary` ánh xạ về Button chung. Không tạo lại bộ nút riêng.

`useUI().notify()` dùng Toast chung; `useUI().confirm()` trả Promise<boolean>.
Đổi tài khoản/role hoặc đăng xuất xóa Toast và hủy xác nhận đang chờ; callback
của danh tính cũ không hiển thị thông báo hay mở xác nhận trên phiên mới.
Lỗi nhập liệu vẫn hiển thị cạnh trường dữ liệu.

## Khung giao diện và SSO

- Bác sĩ, lễ tân và bệnh nhân dùng cùng `DentAiShell`. Mỗi role truyền danh sách
  điều hướng, tiêu đề và nội dung riêng; các route và quyền tiếp tục do guard hiện có quản lý.
- Sidebar desktop thu gọn còn 64px, Tooltip hiển thị tên mục. Mobile dùng Sidebar
  qua portal, khóa phần nền và cuộn trang, giữ focus trong drawer, hỗ trợ Escape
  và trả focus về nút mở khi đóng. Đổi route hoặc chuyển về desktop đóng drawer.
- `AccountMenu` dẫn về hồ sơ dentAI và gọi `logoutToDentAI` để đăng xuất cả hai
  hệ thống. Đổi danh tính hoặc URL đóng menu cũ; chặn bấm đăng xuất nhiều lần.
- Khung SSO dùng cùng layout với trang đích. Sidebar/header chỉ đọc cho đến khi
  đổi vé thành công; không hiển thị danh tính hay mount nội dung và truy vấn dữ liệu của trang đích.
  Thông báo lỗi và liên kết thử lại nằm trong phần nội dung vẫn tương tác được.
- Bệnh nhân thử lại luồng đặt lịch giữ ID ca/ảnh hợp lệ; backend kiểm tra quyền
  và tạo mã tham chiếu mới. Đích cuối vẫn lấy từ phản hồi SSO và `teleEntryTarget`.
- Quản trị viên dentAI tiếp tục chỉ mở quản lý lịch trực trên Tele; menu dùng chung
  không cấp thêm chức năng hoặc quyền của bác sĩ/lễ tân.

## Docker

Compose truyền thêm context nhỏ `ui-foundation` (cấu hình tiếng Việt) cho Web/Tele
và `dentai-ui` (token) cho Tele. Cấu hình đã được khai báo trong các file Compose;
giữ nguyên context frontend hiện có, không đưa backend/model vào image frontend.

Khi build Dockerfile trực tiếp, truyền `--build-context ui-foundation=shared/ui`;
Tele thêm `--build-context dentai-ui=web/frontend/src/styles` khi chạy từ gốc repo.
Các file `.env`, dữ liệu và fixture kiểm thử bị loại khỏi context Tele.

## Kiểm tra khi chuyển một trang

Kiểm tra build cả hai ứng dụng, gửi form/ref, nút loading, link điều hướng,
tab bằng bàn phím, focus/đóng hộp thoại, cuộn nội dung, tiếng Việt, portal,
thông báo khi đổi tài khoản và viewport mobile. Luồng SSO/API và quyền dữ liệu
tiếp tục được kiểm thử với tài khoản demo local.
