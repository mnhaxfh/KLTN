# Đặt lịch theo bác sĩ — hạng mục 3

Nhánh: `feature/giao-dien-dat-lich-chon-bac-si`.

## Phạm vi và phụ thuộc

Trang bệnh nhân `/book` dùng API chọn bác sĩ của hạng mục 1 và API tự xác nhận
của hạng mục 2. Cần gộp cả ba hạng mục trước khi triển khai. Luồng đặt lịch mới:

1. Chọn ngày còn giờ trống.
2. Chọn bác sĩ trực trong ngày đó. Hiển thị theo dữ liệu, không cố định hai bác sĩ.
   Bác sĩ đã hết giờ trống vẫn có tên và trạng thái không thể chọn.
3. Chọn giờ của đúng bác sĩ. Giờ bận, đang giữ chỗ, bị khóa hoặc chưa đủ
   60 phút đều bị vô hiệu hóa và có nhãn giải thích.
4. Nhập lý do khám, chi tiết và ca AI nếu cần, rồi xác nhận.
5. Khi API thành công, hiển thị bác sĩ, ngày giờ, trạng thái **Đã xác nhận**
   và liên kết sang Lịch khám.

Chức năng lễ tân đổi bác sĩ trước ít nhất 30 phút và mốc vào phòng trước
10 phút thuộc các hạng mục tiếp theo. Các API lịch trống cũ của luồng quản lý
vẫn được giữ.

## Nội dung tư vấn và ca AI

- Gộp hai chế độ tư vấn thành một biểu mẫu: lý do khám bắt buộc, chi tiết
  không bắt buộc và ca khám AI không bắt buộc.
- Lý do và chi tiết được ghép thành `reason`, tối đa 500 ký tự. Nội dung dài
  bị báo lỗi để người dùng sửa, không tự cắt.
- Khi mở trang thường, không tự chọn ca gần nhất. Tham chiếu từ SSO phải
  khớp ca/ảnh trong hồ sơ của bệnh nhân; tham chiếu lệch bị chặn.
- Khi chọn ca khác, dùng ngữ cảnh và ảnh xem trước của ca mới. Bỏ đính kèm
  cũng thực hiện được khi danh sách AI đang tải hoặc tải lỗi.
- Quyền sở hữu ca, ảnh và phiên tư vấn tiếp tục do backend kiểm tra.

## Tải dữ liệu, thời gian và gửi lại

- Truy vấn được phân biệt theo tài khoản, ngày và bác sĩ, đồng thời truyền
  tín hiệu hủy. Đổi ngày xóa bác sĩ/giờ; đổi bác sĩ xóa giờ cũ.
- Có trạng thái tải, rỗng, lỗi và thử lại. Không xác nhận bằng dữ liệu đang
  tải hoặc truy vấn lỗi. Lịch trống tự cập nhật mỗi 30 giây.
- Giờ hiển thị theo GMT+7. Mốc 60 phút lấy từ máy chủ và cộng thời gian
  trôi qua bằng đồng hồ đơn điệu của trình duyệt, tính cả thời gian chờ phản hồi.
  Giờ hết hạn tự khóa; backend kiểm tra lại trước khi lưu.
- Bấm liên tiếp chỉ gửi một yêu cầu. `Idempotency-Key` được giữ cho cùng
  nội dung khi thử lại hoặc tải lại trang trong cùng phiên trình duyệt.
- Bộ nhớ phiên chỉ lưu SHA-256 của nội dung và khóa ngẫu nhiên, không lưu
  lý do khám hay tham chiếu hồ sơ thô. Khi storage bị chặn, giữ khóa trong bộ nhớ.
- Nếu mất phản hồi, giữ nguyên biểu mẫu và cho thử lại đúng yêu cầu hoặc
  mở Lịch khám để kiểm tra. Không cho sửa nội dung/ngày/bác sĩ/giờ trong khi
  chưa rõ kết quả. Chỉ xóa khóa chờ khi đã nhận thành công.
- Khi giờ bị người khác chiếm, giữ bác sĩ, xóa giờ cũ và tải lại lịch trống;
  không tự chuyển sang bác sĩ khác.
- Callback của phiên/tài khoản cũ không hiển thị thành công hoặc thông báo
  trên tài khoản mới.

## Quy ước giao diện

Dùng `@app/ui`, provider, icon, theme và tiếng Việt chung theo
`UI_FOUNDATION.md`. Calendar, Dropdown, Input, Textarea, Card, Message,
Skeleton, Tag, Button và Dialog đều đi qua nền tảng PrimeReact hiện có.
Không thêm dependency hoặc provider riêng cho trang.

Desktop có phần tóm tắt bên cạnh. Mobile có thanh xác nhận và Dialog tóm tắt;
khóa đóng khi đang gửi, hỗ trợ Escape khi chưa gửi, không tràn ngang ở 390px.
Calendar giữ DOM ổn định khi đồng hồ kiểm tra hạn giờ cập nhật mỗi giây.

## Kết quả kiểm thử local

- Bộ kiểm thử SDK và khóa yêu cầu: **17/17 đạt**.
- Bản dựng production của Tele patient và Tele staff đạt; lint patient đạt.
- Với API/DB local thật: đổi ngày/bác sĩ, giờ bận/giữ chỗ/khóa, ngày có
  một/hai/ba bác sĩ; bấm xác nhận liên tiếp; đặt thường và đặt kèm ca AI qua
  tham chiếu SSO; lịch tạo đúng bác sĩ và ở trạng thái `confirmed`.
- Với API thật và can thiệp đường truyền: phản hồi thành công bị mất, gửi
  lại trả cùng ID lịch; hai bệnh nhân cùng chọn một giờ thì người gửi sau
  nhận 409, giờ bị khóa và có thể chọn giờ khác.
- Với phản hồi có kiểm soát: tham chiếu ca/ảnh lệch, tải AI lỗi, nội dung
  quá dài, phản hồi ngày cũ về muộn, phản hồi giờ trống chậm và giờ tự hết hạn.
- Khi mất phản hồi, biểu mẫu bị khóa và thử lại giữ nguyên nội dung/khóa.
  Đổi tài khoản qua SSO khi POST đang chờ không đưa dữ liệu, kết quả hoặc
  thông báo của tài khoản cũ vào giao diện mới.
- Kiểm tra mobile: tóm tắt, đóng bằng Escape, mở lại và xác nhận; đổi ca
  bằng tay gửi đúng ngữ cảnh mới.

Tài khoản và lịch minh họa chỉ có trong stack local. Ảnh, fixture và kịch bản
kiểm thử trình duyệt lưu local, không đưa lên Git. Hạng mục này chưa triển khai
server hoặc kiểm thử lại cuộc gọi LiveKit/domain production.

## Bố cục đặt lịch một trang

- Lý do khám, ngày, bác sĩ và giờ cùng nằm trên một trang. Chọn ngày để
  tải danh sách bác sĩ, rồi chọn bác sĩ để xem giờ khám. Đổi ngày hoặc
  đổi sang bác sĩ khác sẽ xóa giờ đã chọn.
- Thẻ bác sĩ hiển thị tên, chuyên khoa, số giờ trống và khả năng đặt theo
  `BookingDoctorOut`. Danh sách có vùng cuộn riêng, hỗ trợ phím mũi tên,
  Home và End. Màn hình từ 768 px có ô tìm tên trong danh sách đã tải.
- Màn hình rộng hiển thị tóm tắt bên cạnh biểu mẫu. Trên điện thoại,
  thanh xác nhận cố định ở đáy màn hình và mở được tóm tắt.
- Khi xác nhận, trang đưa con trỏ đến mục thiếu đầu tiên theo thứ tự
  biểu mẫu. Khi đủ thông tin, hộp thoại tóm tắt cho phép kiểm tra lại
  trước khi gửi. Khung giờ không khả dụng nằm trong mục mở rộng.
- Kiểm tra ở 375 × 812, 768 × 768 và 1280 × 720 bằng dữ liệu tổng hợp,
  gồm tìm và chọn bác sĩ, ca AI đính kèm, giờ hết chỗ, và thử lại khi
  mất phản hồi xác nhận.
