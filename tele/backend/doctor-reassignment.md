# Đổi bác sĩ phụ trách lịch đã xác nhận

Chỉ lễ tân được đổi bác sĩ cho lịch `confirmed` trước giờ khám ít nhất 30 phút theo giờ máy chủ. Đúng mốc 30 phút vẫn được phép. Thao tác giữ nguyên ID lịch, bệnh nhân, giờ, thời lượng, trạng thái, lý do khám, twin/chat và toàn bộ ngữ cảnh AI.

Mọi `VideoCallLog` hoặc transcript gắn lịch đều chặn đổi bác sĩ, kể cả phiên đã đóng, dữ liệu cũ không có `started_at` hoặc thuộc revision trước. Hồ sơ có bác sĩ, chẩn đoán, đơn thuốc, PDF hay timestamp tư vấn cũng chặn, kể cả đã xóa mềm. Hồ sơ AI chưa được khám giữ nguyên; không chuyển kết quả lâm sàng sang bác sĩ mới.

## API

`GET /api/v1/appointments/{id}/doctor-options` chỉ cho lễ tân, trả:

```json
{
  "appointment_id": "uuid",
  "current_doctor_id": "uuid",
  "current_doctor_name": "Bác sĩ hiện tại",
  "schedule_revision": 0,
  "scheduled_at": "2030-11-02T10:00:00+07:00",
  "duration_minutes": 30,
  "server_time": "2030-11-02T09:00:00+07:00",
  "change_deadline": "2030-11-02T09:30:00+07:00",
  "can_change": true,
  "block_reason": null,
  "doctors": [{"doctor_id": "uuid", "full_name": "Bác sĩ", "specialty": null}]
}
```

Danh sách chỉ chứa bác sĩ khác, tài khoản hoạt động, được duyệt, đúng policy danh tính hiện hành, có lịch trực hoạt động và slot `AVAILABLE` đúng cả giờ bắt đầu lẫn kết thúc theo thời lượng lịch. GET không khóa hay giữ chỗ. Lịch không thể đổi trả `can_change=false`, lý do và danh sách rỗng. Không áp dụng mốc 60 phút của luồng tạo lịch mới.

`PUT /api/v1/appointments/{id}/doctor` nhận đúng ba trường:

```json
{"doctor_id": "uuid", "expected_schedule_revision": 0, "reason": "Bác sĩ cũ bận đột xuất"}
```

Revision là số nguyên không âm bắt buộc. Lý do được trim, dài 1–500 ký tự sau trim; trường thừa bị từ chối. Thành công trả `AppointmentOut` với bác sĩ và slot mới, `schedule_revision` tăng một. Lý do thay bác sĩ và lịch sử nội bộ không nằm trong output bệnh nhân/bác sĩ.

Không có lịch: `404`; sai vai trò: `403`; body sai: `422`. Revision cũ, cùng bác sĩ, lịch sai trạng thái, quá hạn, có bằng chứng khám, bác sĩ không đủ điều kiện hoặc hết slot: `409`. Phiên lễ tân hết hiệu lực sau khi đợi khóa: `401`. PUT lặp với revision cũ trả `409`; client tải lại lịch để thấy kết quả hiện tại.

Luồng `/status` từ chối `rescheduled` có giờ mới bằng giờ hiện tại bằng `409`; giữ nguyên giờ và đổi bác sĩ phải đi qua API trên. Đổi sang giờ khác tiếp tục tuân theo luồng đổi lịch hiện có.

`AppointmentOut` có `schedule_revision`, `can_change_doctor`, `doctor_change_deadline`, `doctor_change_block_reason` để hiển thị nút. Quyền và điều kiện luôn được kiểm lại phía máy chủ.

## Giao dịch và khóa

Thứ tự: Appointment `FOR UPDATE`; User của người thao tác, bệnh nhân, bác sĩ cũ/mới theo UUID tăng dần; cả hai Doctor theo UUID với `FOR NO KEY UPDATE`; Schedule theo UUID; giữ slot mới rồi khóa và nhả slot cũ. Cùng thứ tự với `reserve_for_doctor` và xóa lịch trực. Bác sĩ cũ có thể đã bị khóa tài khoản hoặc hủy duyệt; chỉ bác sĩ mới phải đủ điều kiện.

Sau khi đợi khóa, máy chủ kiểm lại tài khoản/vai trò/security version của lễ tân, revision, trạng thái, bằng chứng khám, slot và cutoff. Slot cũ chỉ được nhả khi vẫn `BOOKED`, cùng bác sĩ, bệnh nhân, khoảng giờ, schedule và không có lịch đang hoạt động khác sử dụng. Khoảng giờ slot mới phải đúng thời lượng hiện tại.

Cùng giao dịch: đổi bác sĩ/slot, nhả slot cũ, tăng revision, append `doctor_change_history`, tăng sync sequence và ghi `appointment.updated` vào outbox, lưu thông báo cho bệnh nhân, bác sĩ cũ/mới và lễ tân đang hoạt động đủ điều kiện. Bất kỳ lỗi DB/outbox/thông báo hoặc vượt cutoff trước commit đều rollback toàn bộ.

Lịch sử nội bộ chứa `at`, `actor_id`, `from_doctor_id`, `to_doctor_id`, `from_slot_id`, `to_slot_id`, `reason`, `schedule_revision`. Migration `q5a6b7c8d9e0` kế thừa `p4f5a6b7c8d9`; downgrade từ chối xóa lịch sử đã có dữ liệu.

Realtime phát sau commit qua session riêng; lỗi WS/FCM không đổi phản hồi thành lỗi. Notification data gồm ID lịch, `status=confirmed`, `action=doctor_changed` và revision, không gồm lý do. Audit ghi `appointment_doctor_change` cho PUT, không đọc body.
