# Danh sách bác sĩ dùng cho lịch trực — SCHEDULE-01

Trang lịch trực chung của admin dentAI và lễ tân gọi:

```http
GET /api/v1/admin/doctors?approval_status=approved&for_scheduling=true
```

`for_scheduling` mặc định `false`: các client danh mục/chờ duyệt hiện có giữ hành
vi cũ. Khi bật, danh sách dùng cùng `doctor_eligibility_conditions()` với API
lịch: tài khoản hoạt động, đúng vai trò bác sĩ, đã duyệt và có danh tính dentAI
hợp lệ. Ngoại lệ auth local chỉ áp dụng theo cấu hình test/development hiện có.

Admin local/super-admin không được dùng chế độ phân công. Quyền đọc danh mục
mặc định vẫn như trước. Response tiếp tục dùng `DoctorAdminOut`, email hiển thị
được lấy theo cơ chế doctor directory hiện hành và có `Cache-Control: no-store`.

Nếu bác sĩ bị khóa sau khi lấy danh sách, GET/PUT lịch vẫn bị từ chối. Giao diện
đối soát danh sách, giữ phần chưa lưu riêng và không tự áp dụng lại sau mở khóa.
Một lịch lỗi không được coi là lịch rỗng: chỉ bác sĩ có baseline đã tải thành công
được sửa/lưu. CSV giữ ID đã đối chiếu, xác minh lại trước áp dụng và lưu; nếu danh
sách thay đổi, người dùng phải xem lại preview. Kết quả lưu được báo từng người/ngày.

Lần ghi ngày trực đợi cập nhật tài khoản đang giữ khóa, kiểm tra lại điều kiện
và giữ thứ tự khóa `User -> Doctor -> Schedule/Slot`. Mỗi ngày vẫn xử lý độc lập.
Không tự xóa lịch cũ, đổi approval hoặc điều chỉnh lịch hẹn của bác sĩ bị khóa;
slot BOOKED tiếp tục được bảo vệ. Không có migration trong thay đổi này.

Kiểm thử backend: `tests.test_schedule_directory` cần
`ACCOUNT_LOCK_TEST_DATABASE_URL` trỏ PostgreSQL kiểm thử riêng. Mỗi test dùng
schema riêng và dọn schema sau khi chạy. Giữ các bộ `test_local_auth_policy`,
`test_schedule_access`, `test_booking_schedule_races`, `test_account_state`,
`test_doctor_directory`, `test_doctor_workdays`, `test_feature_access` cùng đạt.

Kiểm thử frontend: `tests/scheduleDraft.test.ts` và `tests/scheduleCsv.test.ts`
trong doctor-admin-app; thêm nghiệm thu trình duyệt bằng cả admin và lễ tân,
đối chiếu dữ liệu đã lưu. Ảnh và dữ liệu kiểm thử chỉ lưu local.
