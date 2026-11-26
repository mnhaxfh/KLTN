# ĐC-01 — Nền yêu cầu điều chỉnh lịch hẹn

ĐC-02 đã bổ sung quy trình phương án, quyết định và khóa API đổi/hủy trực tiếp. Xem [hợp đồng ĐC-02](appointment-change-proposals.md). Phần dưới mô tả nền ĐC-01; thay đổi mới cho phép lễ tân chủ động tạo yêu cầu, bác sĩ hiện tại xem phần công khai của yêu cầu lễ tân tạo, nhưng không được rút hoặc đọc nhật ký nội bộ của yêu cầu đó.

## Phạm vi

Bác sĩ gửi yêu cầu đổi bác sĩ, đổi giờ hoặc đề nghị hủy; lễ tân tiếp nhận/từ chối, bác sĩ rút, bệnh nhân đọc nội dung công khai. Dữ liệu yêu cầu và lịch sử độc lập với lịch chính thức.

ĐC-01 **không đổi** bác sĩ, thời gian, slot, revision lịch, hồ sơ AI hoặc trạng thái lịch khi gửi/tiếp nhận/rút/từ chối. Không tạo phòng gọi hoặc phát thông báo rằng lịch đã được thay đổi.

ĐC-02 bổ sung gửi/áp dụng phương án và xác nhận hộ. ĐC-03–05 làm giao diện. ĐC-06 hoàn tất thông báo/tải bù cho các bước. Quyền cập nhật lịch của API cũ chưa được thay thế ở ĐC-01; khi làm ĐC-02 phải khóa đường bỏ qua quy trình trước khi phát hành toàn luồng.

## CSDL và migration

Migration `r6b7c8d9e0f1` kế thừa `q5a6b7c8d9e0`, tạo:

- `appointment_change_requests`: snapshot lịch, revision nền, loại yêu cầu, lý do nội bộ, nội dung bệnh nhân, khẩn cấp, người tiếp nhận, phiên bản và khóa chống gửi lặp.
- `appointment_change_events`: lịch sử người thao tác, hành động, ghi chú nội bộ; mỗi phiên bản yêu cầu một sự kiện.
- `appointment_change_proposals`: nền phương án, bác sĩ/giờ dự kiến, phiên bản và hạn xác nhận; chưa có API ghi ở ĐC-01.
- `appointment_change_decisions`: nền quyết định, người thao tác, bệnh nhân, kênh web/điện thoại và xác nhận hộ; chưa có API ghi ở ĐC-01.

Mỗi lịch có tối đa một yêu cầu `open`/`in_progress`, được bảo đảm cả ở DB. Mỗi phương án có tối đa một quyết định; kênh web phải do bệnh nhân tự thực hiện, kênh điện thoại phải là thao tác hộ. ĐC-02 phải kiểm tra thêm vai trò, liên hệ và nội dung ghi nhận khi cung cấp API quyết định.

Không backfill, sửa trạng thái hoặc thay đổi slot của lịch cũ. Migration không yêu cầu biến môi trường mới. Downgrade từ chối xóa bảng nếu đã có dữ liệu yêu cầu/phương án/quyết định/lịch sử. Khi triển khai phải có các migration nền #108/#110 trước migration này.

## Hợp đồng HTTP

Tất cả API dưới `/api/v1`, cần Bearer token hợp lệ. Dùng kiểm tra tài khoản/phiên dentAI hiện có, không mở đăng nhập Tele riêng.

| Phương thức và đường dẫn | Vai trò | Ý nghĩa |
|---|---|---|
| POST `/appointments/{appointment_id}/change-requests` | Bác sĩ phụ trách | Gửi yêu cầu |
| GET `/appointment-change-requests` | Bác sĩ/lễ tân/bệnh nhân | Danh sách theo quyền, phân trang |
| GET `/appointment-change-requests/{request_id}` | Bác sĩ tạo yêu cầu/lễ tân/bệnh nhân của lịch | Chi tiết theo quyền |
| POST `/appointment-change-requests/{request_id}/receive` | Lễ tân | Tiếp nhận xử lý |
| POST `/appointment-change-requests/{request_id}/withdraw` | Bác sĩ tạo yêu cầu đang phụ trách lịch | Rút yêu cầu |
| POST `/appointment-change-requests/{request_id}/reject` | Lễ tân | Từ chối yêu cầu, lưu lý do nội bộ |

API tạo yêu cầu bắt buộc `Idempotency-Key: <UUID>`. Ví dụ body:

```json
{
  "kind": "doctor_change",
  "expected_schedule_revision": 2,
  "reason_internal": "Bác sĩ có việc đột xuất",
  "patient_message": "Lễ tân sẽ liên hệ để thống nhất phương án.",
  "is_urgent": true
}
```

`kind` nhận `doctor_change`, `reschedule`, `cancel`. Lý do nội bộ bắt buộc 1–1000 ký tự sau trim; nội dung công khai tùy chọn tối đa 500 ký tự. Không nhận actor, patient_id, doctor_id, hạn tùy chỉnh hoặc trường lạ. Revision là số nguyên không âm, không nhận boolean.

Tạo/gửi lại cùng khóa và nội dung trả HTTP 201 cùng ID, không tạo thêm lịch sử. Cùng khóa nhưng khác nội dung hoặc có yêu cầu khác còn mở trả 409. Khóa được scope theo bác sĩ, fingerprint gồm lịch và payload đã chuẩn hóa; không lưu payload thô vào log.

Body tiếp nhận/rút:

```json
{"expected_request_version": 0}
```

Body từ chối:

```json
{
  "expected_request_version": 1,
  "note_internal": "Lý do xử lý nội bộ",
  "patient_message": "Lễ tân sẽ liên hệ để hỗ trợ."
}
```

Tiếp nhận tăng version, ghi người nhận; lễ tân khác không tiếp nhận hoặc từ chối thay người đang xử lý. Cùng người gửi lại thao tác vừa hoàn tất với phiên bản phù hợp không nhân lịch sử. Bác sĩ được rút yêu cầu đã tiếp nhận nhưng chưa áp dụng; các phương án đang chờ, nếu có, bị thu hồi cùng giao dịch. Từ chối yêu cầu không hủy lịch khám.

Danh sách nhận `appointment_id`, `kind`, `status`, `limit` (1–100, mặc định 50), `offset` (0–10000). Trả `items`, `total`, `limit`, `offset`, mới nhất trước và thứ tự ổn định theo ID.

## Quyền và trạng thái

- Bác sĩ chỉ tạo/xem/rút yêu cầu do mình tạo trên lịch hiện vẫn do mình phụ trách. Bác sĩ cũ mất truy cập sau bàn giao; bác sĩ mới không đọc lý do nội bộ của bác sĩ cũ.
- Lễ tân xem hàng đợi và nhật ký nội bộ. Admin Tele không tự có thêm quyền ở module này.
- Bệnh nhân chỉ đọc yêu cầu của lịch mình; nhận loại, trạng thái, nội dung công khai, thời gian lịch, version, `is_current`, thời điểm. Không nhận lý do nội bộ, mức khẩn cấp, ID nhân sự xử lý hoặc lịch sử ghi chú. Không có nội dung công khai thì dùng câu hướng dẫn cố định theo loại yêu cầu, không lấy lý do nội bộ làm fallback.
- Đối tượng không thuộc quyền trả 404; sai vai trò thao tác trả 403; tài khoản/phiên bị thu hồi trả 401.
- Tạo/tiếp nhận mới chỉ cho lịch confirmed, chưa đến giờ khám và chưa có bằng chứng phiên gọi/nội dung khám, kể cả hồ sơ xóa mềm. Rút/từ chối yêu cầu chưa áp dụng vẫn được phép sau giờ khám/đã có cuộc gọi để kết thúc việc đang chờ, nếu lịch/revision và quyền còn đúng; thao tác này không hủy hoặc đổi buổi khám.
- Yêu cầu: `open` → `in_progress` → `rejected` hoặc `withdrawn`; `resolved` dành cho áp dụng ĐC-02. `superseded` là yêu cầu gắn lịch/revision cũ.
- Nếu API cũ làm lịch thay đổi, GET trả trạng thái hiệu lực `superseded`, `is_current=false` cho yêu cầu đang mở, kể cả bộ lọc/phân trang. GET không ghi DB. Thao tác lên yêu cầu cũ trả 409. Khi tạo yêu cầu mới theo revision hiện tại, yêu cầu cũ và phương án chờ được kết thúc trong cùng giao dịch.

## Thời gian và khóa giao dịch

Gửi yêu cầu khẩn cấp dưới 30/60 phút chưa có nghĩa cho phép áp dụng thay đổi; bác sĩ vẫn có thể báo việc gấp trước giờ khám để lễ tân xử lý.

Helper `proposal_confirmation_deadline` chuẩn hóa UTC và tính hạn cho ĐC-02:

- Cùng thời điểm khám: trừ 30 phút.
- Thay đổi thời điểm: lấy mốc sớm hơn giữa giờ cũ và giờ mới, trừ 60 phút.
- Không có hạn 15 phút từ lúc gửi. Đây là helper nền, ĐC-01 chưa có API xác nhận phương án hoặc quyền ngoại lệ.

Mọi ghi dùng thứ tự Appointment → User → Doctor (nếu bác sĩ) → Request/Proposal. Đọc lại dữ liệu sau khi đợi khóa, kiểm tra lại phiên/quyền/revision và chính sách trước commit. Tạo yêu cầu, cập nhật trạng thái, event và thông báo ĐC-06 cùng commit/rollback; không sửa Appointment hoặc slot. Gửi lại không sinh thêm thông báo; không có lý do nội bộ trong hộp thư. Chi tiết vận hành tại `appointment-change-proposals.md`.

Tranh chấp unique/deadlock/serialization trả 409; lỗi DB khác rollback và trả 503, không đưa SQL/params chứa lý do nội bộ đến middleware traceback. Nhật ký hệ thống chỉ ghi hành động, actor, target và kết quả HTTP.

## Kiểm thử local

Chạy `python -m unittest tests.test_appointment_change_requests -v` trong môi trường có `ACCOUNT_LOCK_TEST_DATABASE_URL` trỏ PostgreSQL kiểm thử. Mỗi ca dùng schema ngẫu nhiên riêng, tự dọn; không dùng dữ liệu production.

Bao phủ phân quyền truy cập chéo, JWT/tài khoản bị khóa, rút/từ chối/tiếp nhận, gửi lặp, các cuộc đua tạo/tiếp nhận/rút, đổi quyền khi chờ khóa, lịch hết hiệu lực, dữ liệu nội bộ và log, rollback, bảo toàn lịch/slot/AI/outbox, migration tiến/lùi và ràng buộc DB.

ĐC-01 không có giao diện mới để chụp. Ảnh, log, tài khoản và script kiểm thử chỉ lưu local ngoài Git. Khi phát hành toàn luồng cần hoàn tất các hạng mục tiếp theo và kiểm thử cả ba vai trò.
