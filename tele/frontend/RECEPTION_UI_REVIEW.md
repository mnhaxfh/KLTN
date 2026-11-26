# Giao diện lễ tân dùng PrimeReact

> Chức năng đổi bác sĩ, giữ nguyên giờ khám và mốc trước ít nhất 30 phút
> được bổ sung tại [DOCTOR_REASSIGNMENT_UI_REVIEW.md](DOCTOR_REASSIGNMENT_UI_REVIEW.md).

## Phạm vi

Hạng mục 3 trên `feature/primereact-tele-giao-dien-le-tan`, kế thừa nền tảng và
khung giao diện của hạng mục 1–2.

| Trang | Component và hành vi |
| --- | --- |
| Quản lý lịch tư vấn từ xa | Card thống kê; InputText tìm kiếm; Dropdown trạng thái; Calendar chọn ngày; DataTable/Paginator; Tag trạng thái; Dialog chi tiết/hủy/đổi lịch; InputTextarea lý do hủy |
| Quản lý lịch bác sĩ | Calendar inline với dateTemplate phân công; Dropdown chọn tháng/năm/bác sĩ; Card, Avatar và Tag; Dialog xem trước/xung đột CSV; DataTable dòng hợp lệ, dòng lỗi và kết quả lưu |

Các component được lấy qua `@app/ui`, dùng provider, theme/token, tiếng Việt,
thông báo và xác nhận chung. Nút thao tác dùng Button chung; icon điều khiển
truyền qua `DentAiIcons`. Không thêm thư viện hoặc provider ở trang.

## Đối chiếu quy ước dentAI

- **D1–D3:** dùng styled mode/theme Lara hiện có; không sửa CSS theme đã sinh,
  không thêm theme riêng, không dùng `!important` hoặc pass-through cho trang.
- **D4:** giữ icon của dentAI và helper ngày giờ hiện có.
- **D7:** API Tele trả mảng lịch đã lọc, chưa có phân trang server. DataTable
  phân trang tại client, cùng `first`/`rows` với Paginator cho danh sách thẻ mobile.
  Không bật `lazy` vì không có hợp đồng phân trang server để đáp ứng nó.
  Trang 2 bắt đầu STT 11 với 10 dòng/trang; thay bộ lọc trở về trang đầu.
- **D8:** giữ input file CSV ẩn, FileReader và parser hiện có. Button chọn file,
  bảng xem trước và hộp thoại xử lý xung đột dùng PrimeReact.
- **D10:** lỗi form ở Message; kết quả thao tác ở Toast chung. Xác nhận lịch,
  vắng mặt và bỏ bản nháp khi chuyển tháng qua xác nhận chung.
- **D11:** Tag trạng thái dùng severity; nhãn ngữ cảnh AI dùng màu token.
- Mobile hiển thị lịch tư vấn dạng thẻ; các nút có vùng bấm tối thiểu 44px,
  hộp thoại qua portal, giữ focus và khóa cuộn. Calendar hỗ trợ bàn phím.

## API và dữ liệu

Giữ endpoint và payload xác nhận/hủy/đổi lịch, lấy khung giờ trống, lấy danh
sách bác sĩ đã duyệt và lưu ngày trực theo tháng. Giữ thuật toán parser CSV,
liên kết email/tên, gộp/ghi đè và xử lý `added`, `removed`, `failed` của từng bác sĩ.
Admin và lễ tân tiếp tục quản lý cùng dữ liệu lịch trực.

Các điều chỉnh của giao diện:

- Lỗi/tải chưa xong hiển thị số liệu chưa xác định; không báo số 0 như dữ liệu đã tải.
- Chưa tải đủ lịch bác sĩ thì không thêm/xóa, nhập CSV hoặc lưu phân công.
- Chuyển tháng có bản nháp phải xác nhận; đóng xác nhận giữ nguyên bản nháp.
- HTTP 200 có ngày lưu thất bại vẫn báo phần lỗi và giữ thay đổi chưa lưu.
- Lý do hủy và lựa chọn đổi lịch được giữ khi API báo lỗi.
- Calendar gửi ngày local dạng `yyyy-mm-dd`. Ngày mở đổi lịch lấy theo múi giờ
  Việt Nam từ thời điểm lịch hẹn, thay cho cắt ngày UTC của chuỗi ISO.
- Query được gắn với danh tính hiện tại; đóng hộp thoại cũ khi danh tính thay đổi.

## Kiểm thử

Build production Web và hai app Tele, TypeScript và kiểm tra file thay đổi đã đạt.
Parser CSV: 19/19 đạt. Kiểm tra ngày qua ranh giới UTC và năm nhuận đạt.

Đã chạy giao diện với backend local thật: thêm/xóa/lưu phân công; gộp/ghi đè
CSV; ngày có bệnh nhân không xóa được, ngày khác vẫn lưu và phần lỗi còn trong
bản nháp; xác nhận/hủy/đổi lịch/vắng mặt; phân trang và bộ lọc; lý do hủy không
mất khi lỗi API; giờ mới gửi đúng UTC tương ứng với giờ Việt Nam. Mobile và
bàn phím của Calendar/Dialog đã được kiểm tra.

Đã kiểm tra tải/lỗi/rỗng, thử lại và khóa sửa khi lịch chưa tải đủ. Hồi quy
SSO bác sĩ/bệnh nhân, menu/hồ sơ/đăng xuất của admin và đăng nhập/hồ sơ sinh viên
đạt. Đây là hồi quy các luồng nêu trên, chưa phải kiểm thử toàn bộ chức năng 5 role.

Các file thay đổi không có cảnh báo lint mới. Hai app còn cảnh báo lint cũ ở
những trang ngoài phạm vi; Vite còn cảnh báo bundle lớn. Các màn hình bác sĩ,
bệnh nhân và cuộc gọi tiếp tục chuẩn hóa ở hạng mục 4–6.

Script, fixture, ảnh chụp và báo cáo chi tiết chỉ lưu local, bị Git bỏ qua.

## ĐC-04 — Xử lý điều chỉnh lịch hẹn

- Tab Yêu cầu điều chỉnh phân trang tại server, lọc loại/trạng thái độc lập
  bộ lọc lịch; dữ liệu nội bộ chỉ có trong workspace lễ tân.
- Lịch confirmed mở Xử lý điều chỉnh từ thẻ/bảng/chi tiết. Thay nút đổi bác sĩ,
  đổi giờ và hủy trực tiếp bằng phương án/quyết định hoặc hủy do cơ sở.
  Giữ xác nhận pending/rescheduled, đổi/hủy legacy, vắng mặt và lịch trực.
- Có tiếp nhận/từ chối yêu cầu; chủ động mở yêu cầu khi bác sĩ chưa gửi;
  chọn đúng bác sĩ/giờ/thời lượng, gửi/thay thế/thu hồi phương án và xem lịch sử.
- Tách lý do nội bộ khỏi nội dung gửi bệnh nhân. Hạn từ máy chủ: 30 phút
  cho cùng giờ, 60 phút theo mốc cũ/mới khi đổi giờ. Phương án chưa giữ chỗ.
- Xác nhận/từ chối hộ cần số khớp hồ sơ, xác nhận thực sự trao đổi và ghi chú.
  Thiếu số thì khóa và hướng dẫn bổ sung. Biên nhận hiện đúng lễ tân/kênh/giờ;
  không liên lạc được không được ghi đồng ý. Hủy do cơ sở có lý do riêng.
- Query theo danh tính, lỗi quyền ẩn nội dung cũ; tải lại, xung đột phiên bản,
  chặn bấm lặp và giữ nguyên thao tác/khóa khi mất phản hồi. Không đóng cửa sổ
  khi chưa rõ kết quả; gửi lại đọc kết quả đã lưu, không áp dụng lần hai.
- Phương án bị thay thế trong lúc đang xem sẽ xóa xác nhận đã trao đổi,
  số nhập và ghi chú cuộc gọi cũ; phải trao đổi lại về đúng phương án mới.
- PrimeReact và biểu tượng/token chung. Cửa sổ cuộn được ở 390px.

Kiểm thử local ĐC-04: 49 ca backend (5 mới + 44 hồi quy), 21 ca client;
build hai app và lint file giao diện sửa đạt. UI thật qua SSO: tiếp nhận,
đề xuất đổi giờ/đổi bác sĩ, từ chối qua điện thoại, thu hồi/thay thế, xác nhận
mất ACK/gửi lại cùng khóa, chủ động mở/từ chối yêu cầu, hủy do cơ sở,
thiếu/sai số điện thoại, lỗi quyền/thử lại và mobile. Chưa phải nghiệm thu
ĐC-05/06, cuộc gọi media hoặc toàn repository.

### Bổ sung ĐC-06

Thông báo yêu cầu mới, phản hồi và hết hạn mở trực tiếp đúng cửa sổ xử lý,
kể cả đang ở bộ lọc hoặc trang khác. dentAI chuyển qua SSO với duy nhất mã
lịch UUID được cho phép; backend vẫn kiểm tra quyền. Hộp thư dùng chung
trạng thái đọc và tải bù sau online/nối lại/focus. Phương án hết hạn được
worker lưu chủ động, lịch chính thức vẫn giữ nguyên.
