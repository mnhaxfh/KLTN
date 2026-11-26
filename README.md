# Telehealth AI — Mã nguồn khóa luận

Bản này dùng mã nguồn Tele từ nhánh dev của AIRC-UMP tại commit 06eb8d4f04395bd724f7cd123a06be16be025eab.

- [Backend Tele](tele/backend): FastAPI, PostgreSQL và tích hợp lịch hẹn, tư vấn.
- [Agent xử lý cuộc gọi](tele/backend/agent-worker): LiveKit và nhận dạng lời nói.
- [Frontend Tele](tele/frontend): ứng dụng bệnh nhân và ứng dụng bác sĩ.
- [Tài liệu kỹ thuật](tele/docs): luồng cuộc gọi, transcript và Live Scribe.

## Chạy thử

Xem [hướng dẫn cài đặt Tele](tele/README.md) để chuẩn bị Docker Compose, file môi trường từ mẫu, dịch vụ AI và model ASR. Sau khi cấu hình, chạy từ thư mục tele:

```sh
docker compose up -d --build
```

Các tệp cấu hình giao diện dùng chung ở shared/ui và token giao diện ở web/frontend/src/styles là đầu vào build của hai frontend. Đăng nhập SSO DentAI và các tích hợp ngoài cần cấu hình dịch vụ tương ứng theo hướng dẫn Tele.
