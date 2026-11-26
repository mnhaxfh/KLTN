# ĐC-02 — Phương án và quyết định điều chỉnh lịch

Được xây trên ĐC-01/PR #113 và nền đặt lịch #107–#112. Đây là phần backend; các màn hình bác sĩ, lễ tân và bệnh nhân tiếp tục ở ĐC-03–05. Chưa triển khai riêng lên production vì các nút đổi/hủy cũ của bác sĩ/lễ tân phải chuyển sang quy trình mới.

## Quy tắc

- Chỉ lễ tân gửi phương án cho một yêu cầu đang mở. Có thể tạo yêu cầu bằng tài khoản lễ tân nếu lễ tân chủ động xử lý, không cần bác sĩ tạo trước.
- Gửi phương án không sửa lịch chính thức và không giữ slot mới. Một yêu cầu chỉ có một phương án đang chờ; gửi bản mới thay thế bản trước.
- Giữ nguyên giờ, chỉ đổi bác sĩ: xác nhận chậm nhất trước 30 phút. Đổi giờ, có thể cùng đổi bác sĩ: trước 60 phút tính theo mốc sớm hơn của giờ cũ/giờ mới. Đúng mốc vẫn được phép. Giờ có múi giờ; thời lượng lấy từ lịch chính thức.
- Backend tính hạn, kiểm tra sau khi chờ khóa và trước commit. Không có ngoại lệ khẩn cấp hay hạn 15 phút.
- Bệnh nhân tự đồng ý/từ chối hoặc lễ tân ghi nhận sau cuộc gọi. Không liên lạc được không được ghi thành đồng ý.
- Xác nhận hộ yêu cầu `contacted_patient: true`, ghi chú không rỗng, số đã liên hệ trùng số trong hồ sơ Patient hiện có. Chấp nhận cách viết `+84`/`0`, bỏ khoảng trắng và dấu phân cách. Không nhận người quyết định hay kênh do client tự gán. Chỉ lưu bốn số cuối cùng để đối soát; không đưa số/ghi chú vào thông báo, nhật ký hệ thống hoặc DTO bệnh nhân.
- Nếu hồ sơ Tele chưa có số điện thoại, API trả 422 để bổ sung/đồng bộ hồ sơ trước khi xác nhận hộ. Không dùng số tùy ý của lễ tân làm nguồn xác thực. Việc hiển thị và bổ sung số liên hệ thuộc màn hình ĐC-04.
- Khi đồng ý: khóa lịch, các User theo ID, yêu cầu/phương án, bác sĩ, lịch trực và slot; kiểm tra revision, phiên/tài khoản, bác sĩ đủ điều kiện, đầy đủ khoảng giờ, slot cũ thuộc đúng lịch, bệnh nhân không trùng lịch và chưa có cuộc gọi/kết quả khám (kể cả hồ sơ xóa mềm).
- Ghi lịch/revision/slot, quyết định, sự kiện, thông báo và outbox trong cùng giao dịch. Lỗi ở bất kỳ bước nào rollback toàn bộ phần áp dụng. Không đổi trạng thái thành `rescheduled`: lịch vẫn `confirmed`, giữ ID, lý do, thời lượng, dữ liệu và tham chiếu AI.
- Hết chỗ hoặc phát sinh lịch trùng khi xác nhận: trả 409, phương án thành `unavailable`, giữ lịch cũ. Hết hạn: trả 409, phương án thành `expired`, không tự hủy hoặc đánh dấu vắng mặt. GET cũng tính trạng thái hết hạn/thay thế theo giờ/revision hiện tại; worker ĐC-06 lưu trạng thái hết hạn chủ động.
- Bệnh nhân từ chối không đóng yêu cầu; lễ tân được gửi bản mới nếu vẫn còn đủ thời gian. Thu hồi phương án khác với hết hạn và rút yêu cầu.
- Đổi bác sĩ cập nhật lịch sử và quyền theo bác sĩ/revision mới. Mốc mở phòng 10 phút dùng giờ chính thức mới. Phương án không tạo phòng gọi.
- Hủy do cơ sở không thể tiếp nhận: chỉ lễ tân, bắt buộc lý do và revision; không cần bệnh nhân đồng ý, không bị giới hạn bởi hạn xác nhận phương án, nhưng không cho hủy bằng luồng này sau khi đã có bằng chứng khám/gọi. Lưu `cancellation_source=provider` và người hủy; không ghi `no_show`. Bệnh nhân tự hủy tiếp tục chính sách hiện có, lưu nguồn `patient`.

## API

Mọi POST mới dưới đây bắt buộc header `Idempotency-Key` là UUID. Gửi lại cùng tài khoản/khóa/nội dung trả kết quả hiện có, không nhân đôi tác dụng. Dùng lại khóa với nội dung khác trả 409. Danh tính lấy từ phiên và được kiểm tra lại dưới khóa.

| API (sau `/api/v1`) | Vai trò | Nội dung |
|---|---|---|
| POST `/appointments/{id}/change-requests` | Bác sĩ phụ trách, lễ tân | Hợp đồng ĐC-01; bổ sung lễ tân chủ động tạo yêu cầu |
| POST `/appointment-change-requests/{id}/proposals` | Lễ tân | `expected_request_version`, `doctor_id`, `scheduled_at` có múi giờ, `patient_message` |
| GET `/appointment-change-requests/{id}/proposals` | Bệnh nhân sở hữu, bác sĩ hiện tại, lễ tân | Tối đa 100 bản mới nhất; không trả lý do nội bộ |
| GET `/appointment-change-proposals/{id}` | Như trên | So sánh trước/sau, hạn, giờ máy chủ, trạng thái, biên nhận quyết định |
| POST `/appointment-change-proposals/{id}/withdraw` | Lễ tân đang xử lý | `expected_proposal_version` |
| POST `/appointment-change-proposals/{id}/decision` | Bệnh nhân sở hữu | `expected_proposal_version`, `choice=approved/rejected` |
| POST `/appointment-change-proposals/{id}/phone-decision` | Lễ tân | Như trên, thêm `contacted_patient=true`, `contact_phone`, `note_internal` |
| POST `/appointments/{id}/provider-cancel` | Lễ tân | `expected_schedule_revision`, `reason` không rỗng |

Phản hồi phương án có `id`, `request_id`, `appointment_id`, `version`, `status`, bác sĩ/giờ cũ và mới, thời lượng, `expires_at`, `patient_message`, revision lịch và `server_time`. Biên nhận `decision` chỉ có kết quả, kênh, người thực hiện, tên hiển thị, cờ xác nhận hộ và thời điểm máy chủ. Không có ghi chú nội bộ hay số điện thoại. Mọi payload đều từ chối trường lạ.

Bác sĩ được xem yêu cầu lễ tân tạo cho lịch mình phụ trách dưới dạng công khai; không nhận lý do/nhật ký nội bộ và không được rút yêu cầu của lễ tân.

Sau bàn giao, bác sĩ mới đọc được danh sách/chi tiết yêu cầu và biên nhận của lịch đang phụ trách, dưới dạng công khai nếu không phải người tạo. Quyền xem không cấp quyền rút yêu cầu của người khác. Bác sĩ cũ và tài khoản không liên quan không còn đọc được yêu cầu/phương án của lịch đã bàn giao.

## Khóa đường cũ và vòng đời

- PUT `/appointments/{id}/doctor`: giữ endpoint tương thích để trả 409 hướng dẫn dùng phương án; không có nhánh đổi trực tiếp bên dưới.
- PUT `/appointments/{id}/status`: bác sĩ không trực tiếp đổi giờ/hủy; lễ tân không trực tiếp đổi giờ/hủy lịch confirmed. Giữ xử lý pending/rescheduled/no_show cũ, bệnh nhân hủy, hoàn tất khám và ghi nhận vắng mặt theo quyền cũ.
- Các thay đổi trạng thái cũ và hoàn tất chẩn đoán kết thúc yêu cầu/phương án chờ trong cùng giao dịch. Phản hồi trên bản đã xử lý/thay thế/revision cũ trả 409.
- Riêng bệnh nhân tự hủy: lịch, slot, kết thúc yêu cầu/phương án, thông báo cho bệnh nhân/bác sĩ/lễ tân và outbox được lưu trong cùng giao dịch. Lỗi lưu thông báo rollback; lỗi phát WS/FCM sau commit không làm thao tác báo thất bại. Outbox mang `notification_source=tele` để dentAI không tạo thêm thông báo projection trùng.
- Gửi lại tự hủy cùng bệnh nhân và cùng lý do trên lịch đã được chính bệnh nhân hủy trả lại kết quả 200, không tạo thêm thông báo/sự kiện/outbox. Nội dung khác trả 409; tài khoản khác vẫn bị kiểm tra quyền trước khi đọc kết quả.
- Thông báo của yêu cầu, phương án và kết quả được lưu bền vững cùng giao dịch. WS/FCM phát sau commit, lỗi phát trực tiếp không làm HTTP báo thất bại giả. Xem vận hành ĐC-06 bên dưới.

## ĐC-06: thông báo, tải bù và hết hạn chủ động

- Tạo/tiếp nhận/từ chối/rút yêu cầu, gửi/thu hồi/từ chối/hết hạn/mất hiệu lực phương án, áp dụng và hủy đều có thông báo tới bệnh nhân, bác sĩ liên quan và lễ tân đang hoạt động có danh tính hợp lệ. Bác sĩ mới được báo khi lịch thực sự được chuyển. Không cấp quyền hồ sơ chỉ vì nhận thông báo.
- Thông báo cùng giao dịch với sự kiện/quyết định; khóa gửi lặp không sinh lại thông báo. Nội dung chỉ có diễn biến công khai; dữ liệu điều hướng có mã lịch, mã sự kiện/yêu cầu khi có, phiên bản và trạng thái. Không đưa lý do nội bộ hoặc ghi chú/số điện thoại vào hộp thư.
- Hộp thư chung dentAI đọc nguồn Tele, không sao chép thêm bản ghi. Bấm thông báo điều chỉnh mở `/appointments?appointment_id=<UUID>` qua SSO hoặc trực tiếp trong Tele; ba role mở lịch độc lập bộ lọc/phân trang. Đích ngoài, tham số lạ/mã sai bị chặn. Bác sĩ đã được thay thấy thông báo kết quả nhưng không được đọc lại hồ sơ cũ.
- Outbox cập nhật chính thức của luồng điều chỉnh mang `notification_source=tele` trong dữ liệu đã ký; receiver vẫn lưu lịch/biên nhận nhưng không tạo thêm thông báo projection trùng. Các sự kiện cũ không có cờ tiếp tục hành vi tương thích; không xóa lịch sử thông báo cũ. Khi cập nhật từng phần, nâng receiver Web trước sender Tele để tránh phát thêm thông báo trong khoảng chuyển tiếp.
- Hai app làm mới lịch, tổng quan, slot, phương án, phòng và hộp thư khi nối lại WS, online, focus/hiện lại và định kỳ 30 giây. API kiểm tra lại quyền; không tin nội dung WS để sửa lịch. WS/FCM là tín hiệu trực tiếp, không cam kết gửi push đúng một lần; bản hộp thư là nguồn bền vững.
- Lỗi dịch vụ xác minh 5xx đóng WS bằng 1013 để nối lại và tải bù, giữ token tại trình duyệt; 401/403 vẫn đóng 4401 và thu hồi phiên. REST và cấp quyền/phòng vẫn kiểm tra tài khoản; media đang hoạt động vẫn bị đóng an toàn khi không xác minh được quyền.
- `python -m app.services.webhook_worker` chạy hai vòng độc lập: outbox đồng bộ dentAI và quét hết hạn mỗi 5 giây, tối đa 100 phương án/lượt. dentAI mất kết nối không chặn quét hạn. Restart tự quét các bản còn chờ, không cần người dùng mở màn hình.
- Quét dùng đồng hồ PostgreSQL sau khóa lịch → yêu cầu → phương án, bỏ qua lịch đang bị khóa và thử lại lượt sau. Tính lại hạn 30/60 phút; chỉ hết hạn khi `now > deadline`, không gia hạn, không đổi lịch/slot/AI hoặc tạo quyết định thay bệnh nhân. Hai worker hoặc API cùng xử lý vẫn chỉ có một kết quả. Lỗi lưu thông báo rollback cả hết hạn và được thử lại.
- Migration `t8d9e0f1a2b3` nối sau ĐC-02, chỉ cho `actor_id=null` ở sự kiện tự động `proposal_expired/superseded`; không mạo danh lễ tân. Không backfill hoặc xóa dữ liệu cũ. Downgrade bị chặn nếu đã có nhật ký tự động.

Khi triển khai cần migrate trước, cập nhật backend, worker, Web và hai app Tele. Healthcheck worker theo dõi cả `/tmp/tele-webhook-worker-heartbeat` và `/tmp/tele-change-expiry-heartbeat`. Kiểm tra log worker, backlog outbox và phương án chờ quá hạn; heartbeat chỉ xác nhận vòng lặp còn hoạt động. Bản ghi lỗi được ghi theo loại lỗi, không in SQL/params.

Kiểm thử bổ sung: `tests.test_appointment_change_sync`, `tests.test_sso`, `tests.test_notifications`, `apps.telemedicine.test_change_navigation`; giữ kiểm thử quyền/cạnh tranh/rollback ĐC-01–05. Gọi media hai phía vẫn cần nghiệm thu trên môi trường RTC thật sau khi tích hợp vào dev.

## Migration và kiểm thử

### Bổ sung ĐC-04: chọn phương án cho lễ tân

`GET /api/v1/appointments/{id}/change-options?target_date=YYYY-MM-DD` chỉ dành
cho lễ tân. Trả `appointment_id`, `schedule_revision`, `server_time` và `options`:
`doctor_id`, `doctor_name`, `scheduled_at`, `expires_at` của từng lựa chọn.
Không nhận hạn do trình duyệt gán, không trả dữ liệu liên hệ, không giữ chỗ.

Gợi ý kiểm tra bác sĩ đủ điều kiện, ngày/giờ trực, slot trống đúng thời lượng,
không giao lịch bệnh nhân, quyền sở hữu slot cũ và bằng chứng khám/gọi. Chỉ đổi
bác sĩ cùng giờ vẫn được liệt kê từ mốc trước 60 phút đến trước 30 phút; không
dùng nhầm cửa sổ đặt lịch mới 60 phút. Gửi/áp dụng vẫn kiểm tra lại toàn bộ,
vì dữ liệu gợi ý có thể thay đổi. GET không khóa hoặc sửa slot.

Giao diện dùng số điện thoại hồ sơ Tele được trả ở chi tiết lịch. Nếu thiếu số,
hiển thị hướng dẫn bổ sung/đồng bộ và khóa xác nhận hộ. Không tự coi số nhập ở
form là số hồ sơ, không bổ sung cơ chế đồng bộ hồ sơ liên hệ trong ĐC-04.
Kiểm thử PostgreSQL: `tests.test_reception_change_options`.

Migration `s7c8d9e0f1a2` nối tiếp `r6b7c8d9e0f1`: thêm bảng khóa gửi lặp, biên nhận số liên hệ đã che, nguồn/người hủy, mở rộng trạng thái/sự kiện. Không sửa lịch hoặc tự backfill dữ liệu cũ. Downgrade từ chối khi đã có dữ liệu ĐC-02 cần bảo toàn.

Kiểm thử mới: `tests.test_appointment_change_proposals`. Các ca ghi lịch trực tiếp trước đây trong `test_doctor_reassignment_postgres` được chuyển sang kiểm thử phương án/quyết định; giữ ca đọc danh sách và chặn endpoint cũ. Các ca overlap của đường đổi giờ cũ dùng lịch pending để tiếp tục kiểm tra nghiệp vụ legacy được giữ lại.

## ĐC-05: tóm tắt cho danh sách lịch của bệnh nhân

`AppointmentOut.active_change_request` bổ sung chiếu cho đúng bệnh nhân sở hữu
lịch; chỉ có ID/loại/trạng thái/phiên bản, không có lý do hoặc người xử lý nội bộ.
`latest_change_proposal` chỉ trả cho bệnh nhân sở hữu, gồm `id`, `request_id`,
`status`, `expires_at`. Bác sĩ/lễ tân không nhận tóm tắt riêng này.

Chọn một phương án mới nhất mỗi lịch bằng truy vấn theo lô; giữ dấu vết khi
yêu cầu đã giải quyết để bệnh nhân mở biên nhận. Tính trạng thái hết hạn/không
còn hiệu lực theo giờ máy chủ và snapshot; GET không sửa trạng thái hay tạo
quyết định. Phản hồi vẫn qua API quyết định ĐC-02, kiểm tra lại trong giao dịch.
Không có migration mới. Kiểm thử: `tests.test_patient_change_projection` và
hồi quy doctor projection/metadata.
