# API lịch trống cho luồng bệnh nhân chọn bác sĩ

## Phạm vi

Hạng mục 1 cung cấp dữ liệu cho thứ tự **ngày → bác sĩ → giờ khám**.
Chưa đổi giao diện đặt lịch, chưa đổi API tạo lịch hẹn hoặc quy trình duyệt.
Không cần migration dữ liệu.

Các API dưới đây có tiền tố `/api/v1/schedule/booking`, yêu cầu Bearer token
của bệnh nhân hoặc lễ tân; áp dụng cùng chính sách khóa tài khoản/SSO hiện có.

| API GET | Tham số bắt buộc | Kết quả |
| --- | --- | --- |
| `/dates` | `from_date`, `to_date` dạng `YYYY-MM-DD` | Danh sách `{date, has_available_slot}` cho toàn khoảng ngày |
| `/doctors` | `target_date` | Bác sĩ đang trực ngày đó: `{doctor_id, full_name, specialty, available_slot_count, can_book}` |
| `/slots` | `target_date`, `doctor_id` dạng UUID | `{doctor_id, target_date, server_time, earliest_booking_at, slots}` |

Mỗi phần tử `slots` có `start_time`, `end_time`, `status`, `can_book`,
`unavailable_reason`. Thời gian trả về có múi giờ `+07:00`; máy chủ tính mốc
đặt lịch theo thời gian UTC, không dựa vào đồng hồ trình duyệt.

## Quy tắc dữ liệu

- Chỉ trả bác sĩ đang hoạt động, đã duyệt, đúng vai trò, có lịch trực đang bật.
  Khi Tele chạy tích hợp, bác sĩ còn phải liên kết với tài khoản dentAI hợp lệ.
- Không cố định số bác sĩ mỗi ngày. Bác sĩ trực nhưng hết chỗ vẫn xuất hiện
  với `available_slot_count: 0`, `can_book: false`.
- Giờ khám phải thuộc đúng bác sĩ, lịch trực và ngày đã chọn. Bác sĩ A bận
  không làm vô hiệu giờ trống của bác sĩ B.
- Chỉ `AVAILABLE` và giờ bắt đầu **ít nhất 5 phút sau thời gian máy chủ**
  mới có `can_book: true`; đúng mốc 5 phút được phép.
- Ngày còn chỗ và số giờ trống của bác sĩ cũng dùng cùng mốc 5 phút.
- Không trả email, điện thoại, mã bệnh nhân, mã lịch hẹn hoặc người đang giữ slot.

| `status` | Điều kiện | `can_book` | `unavailable_reason` |
| --- | --- | --- | --- |
| `AVAILABLE` | Đủ 5 phút | `true` | `null` |
| `AVAILABLE` | Giờ bắt đầu đã qua | `false` | `past` |
| `AVAILABLE` | Chưa đủ 5 phút | `false` | `too_soon` |
| `RESERVED` | Đang giữ chỗ | `false` | `reserved` |
| `BOOKED` | Đã đặt | `false` | `booked` |
| `BLOCKED` | Giờ bị khóa/nghỉ | `false` | `blocked` |

Trạng thái trong DB được ưu tiên; API đọc không tự nhả giờ đang giữ và không
thay đổi dữ liệu. Không có bác sĩ trực trả `[]`; không có giờ của bác sĩ/ngày
hợp lệ trả `404`. Không phân biệt tài khoản bị khóa hay không tồn tại qua lỗi này.

## Giới hạn và tích hợp tiếp

- Khoảng ngày phải đúng thứ tự, tối đa **93 ngày mỗi lần truy vấn** để giới hạn
  khối lượng xử lý; đây không phải giới hạn số ngày được phép đặt trước.
- Ngày `9999-12-31` không được hỗ trợ vì truy vấn cần mốc đầu ngày kế tiếp.
- Sai UUID/ngày trả `422`; sai khoảng ngày trả `400`; sai vai trò trả `403`;
  thiếu hoặc không còn phiên hợp lệ trả `401`.
- Các API `/schedule/available-dates`, `/available-doctors`, `/available-times`
  vẫn phục vụ giao diện cũ, chưa áp dụng mốc mới. Không dùng API đặt mới này
  để quyết định điều kiện đổi bác sĩ trước 30 phút.
- Kết quả chỉ phản ánh thời điểm truy vấn, không giữ chỗ. Hạng mục tạo lịch
  tiếp theo phải kiểm tra lại đúng bác sĩ, lịch trực và mốc 5 phút trong
  giao dịch đặt lịch, xử lý cạnh tranh khi nhiều người chọn cùng giờ.
- Giao diện mới sẽ dùng `can_book` để khóa lựa chọn và `unavailable_reason`
  để giải thích. Chưa chuyển giao diện sang nhóm API này trong hạng mục 1.
