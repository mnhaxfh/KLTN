# Context Tele: đặt lịch, vào phòng và email

Đọc mã nguồn ngày 28/10/2026. Đây là context để đưa cho ChatGPT sinh prompt triển khai tiếp. Kết luận email dưới đây dựa trên code, chưa xác nhận thư đã tới hộp thư thật.

## Kiến trúc và nơi sửa

- `tele/backend`: FastAPI, SQLAlchemy async, PostgreSQL, Alembic; API dưới `/api/v1`.
- `tele/frontend`: React/Vite, pnpm workspace; `apps/patient-app` và `apps/doctor-admin-app`; dùng chung `packages/api-client`, `packages/types`, `packages/ui` trên PrimeReact.
- Video dùng LiveKit; cấp token tại `POST /video/join`; xem policy tại `GET /video/room/{appointment_id}`. Webhook có xác thực tại `POST /video/livekit-webhook`.
- `web/backend`: Django dentAI quản lý tài khoản gốc, SMTP, Celery và đồng bộ với Tele. Tele là nguồn trạng thái lịch hẹn/kết quả khám; webhook outbox đồng bộ sang dentAI.
- Trước khi sửa UI phải đọc `AGENTS.md`, `tele/frontend/DESIGN.md`, `tele/frontend/UI_FOUNDATION.md`. Không thêm dependency, đổi theme sinh tự động hay phá DOM/ref/track video. Không tự tạo dữ liệu lâm sàng.

## Luồng đăng ký tài khoản

- Luồng chính: đăng ký ở dentAI, xác thực OTP email, đăng nhập rồi SSO sang Tele.
- `web/backend/apps/users/views.py`: `RegisterView` tạo tài khoản và OTP rồi gọi `send_otp_email`; `VerifyOTPView` kiểm tra OTP và kích hoạt email/tài khoản. Yêu cầu vai trò bác sĩ còn cần duyệt.
- `web/backend/apps/users/email_service.py` đẩy tác vụ Celery; khi broker không dùng được có fallback thực thi tại chỗ.
- `web/backend/apps/users/tasks.py`: `send_otp_email_task` dùng Django `EmailMultiAlternatives`, SMTP, kiểm tra OTP còn hiệu lực và retry khi lỗi SMTP. Có email xác thực và đặt lại mật khẩu.
- Local Tele `/auth/register` chỉ mở khi policy local auth cho phép; `AuthService.register` tạo User/Profile và không gửi email. Cấu hình mặc định đóng local auth.
- Có code gửi OTP không có nghĩa SMTP, worker và thư đến hộp thư đã được xác minh trong lần kiểm tra này. Không đưa credential hoặc địa chỉ email thật vào prompt.

## Luồng đăng ký lịch khám

1. Trang `apps/patient-app/src/pages/BookAppointmentPage.tsx`: chọn ngày → bác sĩ → giờ → lý do khám, ca AI tùy chọn → xác nhận.
2. API đọc lịch trống: `GET /schedule/booking/dates`, `/doctors`, `/slots`.
3. `POST /appointments` bắt buộc `doctor_id` và header UUID `Idempotency-Key`; backend tự lấy bệnh nhân từ tài khoản.
4. `app/services/appointment_booking.py` giữ đúng bác sĩ, khóa slot, chặn lịch bệnh nhân giao nhau, kiểm tra quyền hồ sơ AI. Lịch được tạo thẳng `confirmed`, không chờ lễ tân duyệt.
5. Slot, lịch, khóa chống gửi lại, AI context, webhook outbox và thông báo cùng giao dịch. Gửi lại cùng khóa/nội dung trả lịch cũ, không gửi thông báo mới.
6. Bệnh nhân, bác sĩ được chọn và lễ tân hợp lệ nhận thông báo được lưu DB, sau commit phát WebSocket/FCM nếu kênh hoạt động.

Mốc đặt mới đã đổi từ 60 xuống **5 phút** tại `app/core/booking_policy.py` (`BOOKING_MIN_LEAD_MINUTES`). Cùng policy áp dụng đọc ngày/bác sĩ/slot và kiểm tra tạo lịch trước/sau khóa, trước commit. Frontend dùng `earliest_booking_at`/`server_time` của backend và đã cập nhật nhãn 5 phút. Đúng mốc được phép, nhưng thời gian thực tiếp tục trôi nên chọn giờ sát ranh giới có thể hết hạn khi gửi.

Mốc 5 phút không tạo giờ tùy ý: vẫn phải có slot của bác sĩ. Lịch trực mặc định chia 30 phút. Các hạn đổi bác sĩ 30 phút, đổi giờ 60 phút thuộc nghiệp vụ khác, giữ nguyên.

## Chính sách vào phòng đã sửa

- Chỉ lịch `confirmed`, tài khoản và quyền hiện hành hợp lệ mới được tham gia.
- Bác sĩ đang phụ trách có thể vào sớm bất kỳ lúc nào trước hạn tham gia.
- Bệnh nhân được vào khi `now >= scheduled_at - 10 phút` HOẶC bác sĩ đã thật sự kết nối để mở phiên hiện tại.
- Dùng biên nhận webhook LiveKit có sẵn trong `livekit_events`, đúng log phiên và identity `doctor:<id>`. Không thêm cột/bảng hoặc migration; xin token hoặc mở URL chưa đủ.
- Bằng chứng chỉ có hiệu lực với cùng revision, cùng bác sĩ/bệnh nhân, phiên chưa kết thúc/thu hồi. Log legacy, bác sĩ khác và phiên cũ không mở sớm lịch mới.
- Khi webhook trễ, GET trạng thái phòng/POST join có fallback chỉ đọc participant LiveKit. Lỗi xác minh trả 503 và cho thử lại. Fallback không lưu bằng chứng mới: nếu webhook chưa được lưu và bác sĩ đã rời phòng, bệnh nhân chưa vào sớm được cho tới khi có bằng chứng hoặc tới mốc 10 phút.
- `app/services/appointment_attendance.py`: `time_policy(..., viewer_role=...)` là nguồn policy; `appointment_metadata.py` chiếu cho danh sách/chi tiết; `video_service.py` kiểm tra thực sự trước token.
- `join_opens_at` vẫn là mốc 10 phút theo lịch. Frontend phải dùng `can_join` và `join_too_early` theo vai trò từ server, không suy luận quyền từ `join_opens_at` hay đồng hồ client.
- Danh sách chỉ đọc bằng chứng đã lưu; có thể chờ chu kỳ làm mới hiện tại. Trang gọi chờ cập nhật mỗi 4 giây. Không thay query key/polling trong thay đổi này.
- Hạn tham gia vẫn là giờ khám + thời lượng + `APPOINTMENT_GRACE_MINUTES`. Sau hạn chỉ được reconnect phiên hiện tại đã xác minh bệnh nhân tham gia; bác sĩ mở sớm không tự gia hạn.
- Khi có biên nhận webhook hợp lệ, bác sĩ mất kết nối tạm thời vẫn được coi là đã mở cho tới khi phiên kết thúc/thu hồi/hết hạn. Nếu chỉ có fallback hiện diện và chưa có webhook, trạng thái được kiểm tra lại ở mỗi request.
- Lưu hoàn tất ca và kết thúc video là hai thao tác riêng.

Đã bỏ cột và migration mới theo yêu cầu. Thay đổi này dùng schema hiện có của dự án, không cần migration bổ sung. Các container hiện tại không mount source backend/frontend; phải rebuild/recreate các service Tele liên quan để dùng code mới. Chưa tự thay đổi stack đang chạy trong tác vụ này.

## Kết quả kiểm tra thông báo/email

- Đăng ký tài khoản dentAI: **có luồng OTP email trong code**; chưa kiểm chứng SMTP/hộp thư thật.
- Đặt lịch thành công: **có thông báo DB/WebSocket/FCM cho bệnh nhân và bác sĩ**, cùng lễ tân hợp lệ; **chưa có email xác nhận đặt lịch**.
- Gần đến giờ gọi: **chưa thấy tác vụ nhắc lịch hoặc gửi email cho hai phía**. Poll UI không phải bộ lập lịch gửi email.
- Kết thúc video: `VideoService.end` ghi nhận attendance rồi đóng/thu hồi phiên; **chưa có email kết thúc cuộc gọi**.
- Lưu kết luận/hoàn tất ca: `DoctorService.diagnose` lưu bệnh án, đổi lịch thành `completed`, phát webhook kết quả sang dentAI và thông báo kết quả cho bệnh nhân khi có NotificationService; **chưa có email kết quả cho bệnh nhân hoặc bác sĩ**.
- `NotificationService` của Tele chỉ lưu DB, WebSocket và Firebase push; không có SMTP. Không nhầm notification hay webhook đồng bộ với email.

## Prompt gợi ý cho ChatGPT sinh prompt triển khai email

> Dựa trên context và các đường dẫn code phía trên, hãy soạn prompt triển khai email cho Tele/dentAI. Phải phân biệt OTP đăng ký tài khoản, xác nhận đặt lịch, nhắc trước giờ khám, kết thúc video và hoàn tất bệnh án. Tận dụng Django SMTP/Celery hiện có nếu phù hợp; nêu rõ nguồn sự kiện và hệ thống sở hữu lịch, không giả định Tele đã có mailer hoặc reminder scheduler. Thiết kế lưu yêu cầu gửi bền vững sau commit, retry và chống trùng theo lịch + revision + loại email + người nhận. Khi đổi giờ/bác sĩ/hủy/hoàn tất phải loại bỏ reminder cũ. Với lịch đặt trước chỉ 5 phút, quy định rõ nhắc ngay hay bỏ qua mốc nhắc 10 phút đã qua, tránh gửi trùng email xác nhận. Email không chứa chẩn đoán/đơn thuốc hoặc dữ liệu lâm sàng thô; chỉ thông tin lịch cần thiết và link yêu cầu đăng nhập. Không đổi API contract, phân quyền hoặc luồng lưu/hoàn tất ca ngoài phạm vi. Đề xuất test thời gian GMT+7, hai vai trò, webhook trễ/trùng, worker lỗi, lịch đổi revision và xác minh SMTP bằng mailbox kiểm thử. Liệt kê những quyết định sản phẩm còn cần chốt, không tự khẳng định email đã gửi thành công.

## Kiểm thử cần giữ

- Đặt lịch ở 4:59 bị chặn, đúng 5:00 được phép; thời gian chờ khóa/flush vượt mốc phải rollback; gửi lại cùng khóa không tạo trùng.
- Bác sĩ vào sớm; bệnh nhân trước 10 phút bị chặn khi chưa mở; được vào sau webhook/quan sát bác sĩ thật; identity khác, phiên cũ/đã đóng và revision khác bị chặn.
- Đúng mốc trước 10 phút vẫn được vào khi bác sĩ chưa vào; lỗi LiveKit không cấp credential; quyền tài khoản, khóa đồng thời, hạn attendance và reconnect giữ nguyên.
- Kiểm tra đọc biên nhận đúng log/identity trên schema hiện có, không cần cột mới; typecheck, lint và build hai frontend khi sửa `@app/ui`.

## Kết quả lượt kiểm tra ban đầu của policy không thay đổi schema

- Chạy nhóm vào phòng, webhook, schema cũ, lịch trống và attendance policy: **75 passed, 2 skipped, 51 subtests passed** trong một lượt.
- Có test xác minh schema không thêm cột, dùng đúng biên nhận doctor của phiên hiện tại, fallback hiện diện chỉ đọc, webhook thiếu/bác sĩ vắng, phòng hết hạn, identity sai và các mốc giờ.
- Hai test cần LiveKit thật được bỏ qua vì chưa cấu hình môi trường tương ứng.
- SDK đặt lịch/phòng gọi **9/9 đạt**, typecheck/lint/build cả hai frontend đã đạt ở lượt sửa trước; frontend không thay đổi thêm khi bỏ migration. Build staff còn cảnh báo chunk lớn hơn 500 kB.
- Phần thêm cột/migration của lượt sửa ban đầu đã được gỡ. Alembic head trở về `v0f1a2b3c4d5`; model log và service webhook giữ nguyên; `git diff --check` đạt.
- Chưa kiểm thử camera/microphone hoặc RTC thật, viewport trên trình duyệt, SMTP/hộp thư thật. Chưa rebuild/recreate các container đang chạy, chưa chạy migration trên dữ liệu ứng dụng và chưa commit.

## Xác minh sau sửa PR #122 — 28/10/2026

- Sửa logger của nhánh tạo phòng lỗi. Test HTTP/PostgreSQL đã tái hiện lỗi trước sửa và xác nhận sau sửa: lỗi kết nối/SDK/timeout trả 503, không cấp token hoặc lưu cuộc gọi thành công giả, nhả khóa và cho phép thử lại.
- Sửa agent nhận audio: đăng ký callback trước `connect`, đọc cả publication đã tồn tại, chống xử lý trùng, hỗ trợ subscribe lại và đóng task/AudioStream/HTTP client theo vòng đời phòng. Giải mã CPU chạy ngoài event loop; log không ghi nội dung tư vấn hoặc chuỗi lỗi có thể chứa credential.
- Backend: **312 đạt, 2 bỏ qua, 167 subtest đạt** trong bộ chính. Hai ca RTC bị bỏ qua trong bộ chính đã chạy riêng với LiveKit/webhook thật và **2/2 đạt**. Thêm **18 ca, 5 subtest đạt** cho mốc đổi bác sĩ 30 phút và đổi giờ 60 phút.
- Agent: **7 ca đạt**; frontend: **150 ca đơn vị và 49 ca trình duyệt đạt**. Hai app typecheck/production build đạt. Oxlint kiểm tra 59 file staff, 27 file patient và 43 file UI chung, không có diagnostic. Cảnh báo bundle staff trên 500 kB vẫn còn.
- PostgreSQL mới đã lên head `v0f1a2b3c4d5`. Fixture tại `u9e0f1a2b3c4` nâng cấp và giữ nguyên lịch hẹn, khóa đặt lịch, bệnh án, tài khoản. Đây là migration **Live Scribe**, tách biệt với policy demo vốn không thêm schema. Các fixture migration cũ đã được cập nhật để bỏ đúng các bảng/cột tạo sau baseline.
- E2E local dùng hai phiên trình duyệt SSO độc lập, RTP audio/video thật với nguồn camera giả lập và WAV tiếng Việt mẫu công khai, agent Sherpa thật và provider AI giả lập theo giao thức Ollama. Transcript có đủ hai role; draft cập nhật lên UI. Không dùng dữ liệu bệnh nhân thật.
- Bác sĩ sửa/khóa draft; xung đột phiên bản giữ nội dung để thử lại; restart backend khôi phục nội dung, khóa và cursor. Provider 429/503/timeout không ngắt transcript; AI phục hồi sau lỗi. Kịch bản timeout dùng cấu hình local 2 giây rồi khôi phục mặc định.
- Chỉ sau thao tác chèn/xác nhận mới lưu một bệnh án; lưu hoàn tất giữ video đang chạy, kết thúc video là thao tác riêng. Draft cuối được đánh dấu `final`. Tắt Live Scribe vẫn gọi/nhận transcript được; bệnh nhân reload/vào lại tiếp tục có transcript mới. Bệnh nhân, lễ tân và bác sĩ khác bị chặn đọc draft bằng HTTP 403.
- Một lượt backend chạy cùng ASR/browser bị timeout chờ fixture DB 5 giây và bị dừng để chẩn đoán; lượt chạy lại đầy đủ ở trên đạt. Không đổi timeout hoặc nới điều kiện quyền trong test.
- Giới hạn: chưa chạy model Ollama nội bộ thật do máy thiếu tài nguyên/model; chưa xác minh SMTP. Kịch bản chủ động dừng LiveKit local bị công cụ tự động từ chối `blocked by policy`; các ca lỗi tạo phòng được kiểm bằng test HTTP/PostgreSQL và các cuộc gọi thành công dùng LiveKit thật. Kết quả local không xác nhận NAT/firewall Internet trên server.
- Trước production cần chốt riêng việc áp dụng mốc đặt trước **5 phút** của policy demo. Các thay đổi và kiểm thử lượt này không triển khai lên server.
