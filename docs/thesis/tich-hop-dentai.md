# Điểm tích hợp DentAI–Tele

DentAI quản lý người dùng và ca ảnh. Tele điều phối lịch tư vấn, phòng LiveKit, bản nháp ghi chép và phiếu. Lịch hẹn là khóa đối chiếu các bước tích hợp.

| Bước | Hệ thống và hợp đồng | Mã và bằng chứng |
| --- | --- | --- |
| 1. SSO và chọn ca | DentAI cấp vé ngắn hạn cho phiên và ngữ cảnh ca/ảnh. Tele đổi vé và giữ tham chiếu. Vé không tồn tại, hết hạn hoặc đã dùng có phản hồi riêng theo test. | Backend DentAI ở web/backend/apps/telemedicine, API Tele ở tele/backend/app/api. [Ca SSO](../../evaluation/p0-regression-r1/test_cases_before_after.csv). |
| 2. Đặt lịch và mở phòng | Tele kiểm tra khung giờ, quyền và trạng thái lịch trước khi mở phòng. Integration dùng danh tính của bác sĩ và người bệnh trên cùng phòng. | [API Tele](../../tele/backend/app/api), [Agent Worker](../../tele/backend/agent-worker), [Timeline](../../evaluation/p0-integration-r2/integration_timeline.csv). |
| 3. Nháp và kết luận | Agent Worker lưu segment theo vai. Live Scribe tạo bản nháp có nguồn dẫn. Bác sĩ chỉnh sửa, khóa trường và xác nhận nội dung phiếu. | [Backend Tele](../../tele/backend/app), [Tài liệu Tele](../../tele/docs), [Kết quả khóa/chốt](../../evaluation/p0-integration-r2/integration_timeline.csv). |
| 4. Phiếu và đồng bộ | Tele lưu PDF và kiểm quyền đọc theo lịch. Webhook đồng bộ trạng thái và tham chiếu kết quả về DentAI, có kiểm chữ ký và xử lý sự kiện trùng. | DentAI ở web/backend/apps/telemedicine. [Các phép thử SYN và PDF](../../evaluation/p0-regression-r1/test_cases_before_after.csv). |

Trong INT-01-r2, SSO và các thao tác nghiệp vụ chạy qua API, media phát bằng LiveKit SDK, còn tạo và mở PDF dùng Chrome. Bằng chứng áp dụng cho luồng tích hợp trên một lịch. Hai backend cần cấu hình cùng một môi trường khi chạy lại.

Mốc đối chiếu phía DentAI là nhánh dev của AIRC-UMP. Xem [ghi chú phiên bản](phien-ban.md). Người được cấp quyền upstream có thể tra [mã tích hợp DentAI tại mốc gốc](https://github.com/phineasnguyn/AIRC-UMP/tree/06eb8d4f04395bd724f7cd123a06be16be025eab/web/backend/apps/telemedicine).
