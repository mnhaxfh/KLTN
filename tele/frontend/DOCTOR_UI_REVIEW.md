# Giao diện bác sĩ Tele dùng PrimeReact

## Phạm vi hạng mục 4

Feature `feature/primereact-tele-giao-dien-bac-si`, kế thừa hạng mục 1–3.

| Giao diện | Component |
| --- | --- |
| Lịch hẹn của tôi | Card, TabMenu, InputText, Dropdown, Calendar, Paginator, Tag và Button |
| Chi tiết lịch hẹn | Sidebar qua AppointmentPanel, Tag và Button |
| Xem bệnh án từ lịch hoàn thành | Dialog qua A4Sheet, Button và Message; giấy giữ HTML phục vụ in |
| Transcript cuộc hẹn | Sidebar qua AppointmentPanel, Skeleton, Message và Button |
| Lịch làm việc | Calendar inline với dateTemplate, Card, Tag và Button |

Các component dùng cùng `@app/ui`, provider, theme/token, tiếng Việt và icon của
dentAI. Không thêm dependency, theme/provider ở trang hoặc route/quyền mới.

## Đối chiếu quy ước

- **D1–D3:** styled mode và theme hiện có; chỉ dùng token và utility. Pass-through
  nhỏ được tập trung tại các wrapper cửa sổ cho vùng cuộn và ARIA. Quy tắc
  `!important` chỉ nằm trong CSS in giấy A4, theo ngoại lệ in hiện có.
- **D4:** icon qua DentAiIcons; thời điểm lịch hẹn hiển thị và nhóm theo múi giờ
  Việt Nam. Ngày Calendar là ngày thuần, không đổi sang UTC trong payload.
- **D7:** API trả mảng, lọc/phân trang tại client; không bật lazy giả. Giữ bộ lọc,
  thẻ lịch và trang trên URL. Thay bộ lọc về trang 1; tải lại URL giữ trạng thái.
- **D10:** lỗi tải có thử lại; số liệu chưa tải được hiển thị `—` thay cho 0.
  Lỗi thao tác ở Message; thành công và lỗi sao chép ở Toast chung. Bỏ ngày làm
  việc dùng xác nhận chung, từ chối xác nhận không gọi API xóa.
- **D11:** trạng thái lịch và slot dùng Tag qua Badge, không tự vẽ khối màu trạng thái.
- Hộp bệnh án dùng Dialog để giữ focus, Escape và khóa cuộn. Sidebar chi tiết/
  transcript bổ sung nền inert và vòng focus như DentAiShell; đóng trả focus
  về nút mở. Nội dung dài cuộn trong vùng riêng. Mobile kiểm tra 375px.

## API và hành vi được giữ

Giữ API lấy lịch hẹn/ngày làm việc/slot, đăng ký/bỏ ngày, khóa/mở slot, lấy
bệnh án theo bệnh nhân rồi khớp appointment_id, và đọc transcript. Link vào
cuộc gọi và hồ sơ bệnh nhân giữ nguyên route và điều kiện trạng thái.

Các điều chỉnh của giao diện:

- Chọn ngày rồi bấm Đăng ký để tránh ghi lịch ngay khi bấm nhầm ô ngày.
- Ngày đã qua chỉ xem; slot BOOKED/RESERVED không chỉnh sửa.
- Không cho ghi lịch khi lịch đang tải/lỗi, không cho sửa slot khi slot đang
  tải/lỗi; chống gửi lặp thao tác trong khi đang xử lý.
- Query lịch hẹn/ngày/slot gắn với danh tính. Đổi danh tính đóng các cửa sổ cũ;
  phản hồi thao tác cũ không tạo thông báo trên phiên mới.
- Hai trường ngày cập nhật độc lập, giữ bản nhập đồng bộ trong Calendar và
  URL ngay cả khi nhập liên tiếp. Ngày sai hoặc khoảng ngày ngược chặn truy vấn.
- Transcript rỗng không giữ nội dung ca trước; lỗi clipboard có thông báo.
- Bệnh án lỗi/tải chưa xong không cho in như bản hoàn chỉnh. CSS in chỉ hiện
  giấy, mở toàn bộ vùng cuộn và ẩn giao diện phía dưới.

## Phần tiếp tục theo các hạng mục sau

Hạng mục này chuyển hai module lịch và ba cửa sổ mở từ lịch. Hai route riêng
`/doctor/patients/:patientId`, `/medical-records/:id` và phiếu PDF
`ConsultationReportA4Modal` vẫn giữ phần giao diện chuyên biệt hiện có; cần
kiểm kê trong đợt rà soát còn lại. Không coi toàn bộ Tele đã chuyển xong.

Giao diện bệnh nhân và các điều khiển cuộc gọi tiếp tục theo hạng mục 5–6.
Giấy A4 giữ HTML; video, ảnh và phần dữ liệu lâm sàng chuyên biệt không được
thay cơ chế xử lý chỉ để đổi thư viện giao diện.

## Kiểm thử local

Production build Web, Tele staff và Tele patient đạt. File sửa sạch lint; các
cảnh báo cũ ở trang chi tiết bệnh án, cuộc gọi và compat button còn nằm ngoài
phạm vi. Vite vẫn cảnh báo bundle lớn.

Đã kiểm tra bằng API thật: đăng ký ngày, khóa/mở slot, tải lại, bỏ ngày và từ
chối xóa ngày đã có bệnh nhân. Kiểm tra lịch hẹn gồm phân trang/URL/tải lại,
tìm kiếm, khoảng ngày, chi tiết và link cuộc gọi. Bệnh án dài và transcript dài
cuộn được; sao chép đủ transcript; chế độ in chỉ hiển thị giấy.

Kiểm tra lỗi/rỗng/thử lại cho lịch hẹn, ngày làm việc, slot, bệnh án và transcript;
lỗi clipboard có thông báo. Kiểm tra focus/Escape, mobile 375px, tablet 768px
và desktop; ô ngày Calendar mobile có vùng bấm 44×44px. Hồi quy SSO bác sĩ/
bệnh nhân không tải dữ liệu riêng trước khi đổi vé, khung không nhảy và vé hết
hạn thử lại được. Luồng bệnh nhân giữ mã ca/ảnh hợp lệ khi thử lại.

Đây không phải kiểm thử toàn bộ năm role, GPU/CBCT hoặc cuộc gọi hai phía.
Ảnh, fixture, script và báo cáo kiểm thử chi tiết chỉ lưu local, không đưa lên Git.

## ĐC-03 — Bác sĩ yêu cầu điều chỉnh lịch hẹn

- Lịch hẹn/chi tiết có “Yêu cầu thay đổi”, “Theo dõi yêu cầu” và dấu nhận biết
  yêu cầu đang mở. Tab “Yêu cầu điều chỉnh” lọc các lịch đang có yêu cầu còn hiệu lực.
- Form chọn đổi bác sĩ, đổi giờ hoặc đề nghị hủy; nhập lý do nội bộ, mức ưu tiên
  và gợi ý thời gian nếu đổi giờ. Gợi ý được lưu cùng lý do nội bộ cho lễ tân,
  không tự gán giờ khám hoặc phát nội dung này cho bệnh nhân.
- Xem lịch sử xử lý, phương án trước/sau, hạn xác nhận và biên nhận quyết định.
  Chỉ rút được yêu cầu của mình còn hiệu lực; không có nút áp dụng phương án hoặc
  đổi/hủy trực tiếp của bác sĩ. Hạn đổi giờ 60 phút/đổi bác sĩ cùng giờ 30 phút
  vẫn do backend kiểm tra; mức khẩn cấp không vượt hạn.
- API lịch trả khả năng gửi và tóm tắt yêu cầu theo đúng quyền/snapshot. Bằng
  chứng gọi hoặc khám, kể cả hồ sơ đã xóa mềm, khóa thao tác gửi. Nội dung nội bộ
  không được thêm vào danh sách lịch dùng chung.
- Gửi lặp được chặn; mất phản hồi giữ nguyên nội dung/khóa để gửi lại. Tải lại
  định kỳ không làm biến mất form hay bản nháp. Xung đột đọc lại trạng thái;
  mất quyền ẩn nội dung chi tiết cũ và khóa thao tác. Đổi danh tính đóng cửa sổ cũ.
- Dùng Dialog/Dropdown/Checkbox/Input/Tag/Toast chung qua `@app/ui`, cùng theme,
  biểu tượng dentAI; không dùng theme riêng, `unstyled` hoặc `pt`.
- Đã kiểm tra build hai app, 17 ca client và 18 ca backend liên quan; UI thật
  qua SSO local, cả ba loại yêu cầu/rút, mất phản hồi sau khi đã lưu, giữ bản
  nháp qua polling, phương án lễ tân, lỗi quyền/thử lại và mobile 390px cuộn được.
  Hai cửa sổ bệnh án/transcript cũng đã có khóa React riêng để tránh trùng khóa.
- Nền phụ thuộc ĐC-01/02. Giao diện lễ tân/bệnh nhân và tích hợp thông báo đầy
  đủ tiếp tục ở ĐC-04–06; chưa triển khai quy trình riêng lẻ lên production.

### Bổ sung ĐC-06

Thông báo tiến trình mở đúng lịch qua SSO từ dentAI hoặc trực tiếp ở Tele,
không phụ thuộc tab/trang/bộ lọc. Mã sai được báo lỗi; bác sĩ đã được thay
không đọc lại dữ liệu lịch cũ. Online, nối lại WS, focus và polling tải lại dữ
liệu có kiểm tra quyền. Nhật ký hết hạn tự động có tác nhân hệ thống.
