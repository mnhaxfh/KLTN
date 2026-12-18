# Tele–DentAI · Mã nguồn và thực nghiệm khóa luận

Tele là phân hệ tư vấn nha khoa từ xa tích hợp với DentAI. Hồ sơ này giúp đối chiếu kết quả Chương 4 với phép thử, phiên bản mã và giới hạn của từng bằng chứng.

## Bắt đầu từ đây

1. [Đọc PDF khóa luận](docs/thesis/khoa-luan-tele-dentai.pdf).
2. [Xem kết quả thực nghiệm](evaluation/README.md) hoặc [tra ma trận P0.7](evaluation/requirements-traceability-r1/requirements_traceability.md).
3. [Đối chiếu các điểm tích hợp DentAI](docs/thesis/tich-hop-dentai.md) và [phiên bản mã](docs/thesis/phien-ban.md).

## Mã Tele

- [Backend và nghiệp vụ](tele/backend) · FastAPI, PostgreSQL, lịch hẹn, tư vấn, phiếu.
- [Agent Worker](tele/backend/agent-worker) · LiveKit và nhận dạng giọng nói.
- [Frontend Tele](tele/frontend) · ứng dụng người bệnh và ứng dụng bác sĩ, dùng thành phần từ shared/ui và token trong web/frontend/src/styles.
- [Tài liệu kỹ thuật](tele/docs) · luồng cuộc gọi, transcript và Live Scribe.

Xem [hướng dẫn chạy Tele](tele/README.md) để cài Docker Compose, tạo cấu hình cục bộ từ mẫu và chuẩn bị model ASR. Chạy lệnh dưới đây trong thư mục tele sau khi điền cấu hình. Tích hợp SSO, ảnh và đồng bộ cần một hệ thống DentAI được cấp quyền và có cấu hình tương ứng.

~~~sh
docker compose up -d --build
~~~
