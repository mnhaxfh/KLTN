**KẾ HOẠCH TRIỂN KHAI TÍCH HỢP API**

_API Integration Specification & Technical Implementation Plan_

**Tích hợp hệ thống dentAI và hệ thống Telemedicine**

| **Thông tin**      | **Nội dung**                                 |
| ------------------ | -------------------------------------------- |
| Phiên bản tài liệu | v1.0                                         |
| Ngày lập           | 11/09/2026                                   |
| Phạm vi            | Tích hợp dữ liệu giữa dentAI và Telemedicine |
| Giao thức          | RESTful API over HTTPS                       |
| Định dạng dữ liệu  | application/json                             |
| Môi trường         | Staging/Sandbox và Production                |

_Tài liệu dùng chung cho hai bên phát triển và kiểm thử tích hợp_

# 1\. Tổng quan và mục tiêu

Tài liệu này quy định thống nhất cách thức trao đổi dữ liệu giữa hệ thống dentAI và hệ thống Telemedicine. Mục tiêu là để hai bên có cùng một API contract trước khi triển khai, hạn chế sai khác về dữ liệu, xác thực, xử lý lỗi và cơ chế thử lại.

- Chuẩn hóa cấu trúc request/response giữa hai hệ thống.
- Thống nhất cơ chế xác thực bằng API Key và chữ ký HMAC-SHA256.
- Đảm bảo dữ liệu được truyền qua HTTPS và có thể kiểm tra tính toàn vẹn.
- Quy định rõ bên gửi, bên nhận và trách nhiệm của từng bên.
- Hỗ trợ triển khai độc lập trên Staging trước khi chuyển sang Production.

# 2\. Kiến trúc và phạm vi tích hợp

Trong phạm vi tài liệu này, dentAI và Telemedicine được xem là hai hệ thống độc lập trao đổi dữ liệu thông qua REST API.

```
┌──────────────────────┐
│        dentAI        │
│ AI / Patient Data    │
└──────────┬───────────┘
           │
           │ REST API + HTTPS
           │ API Key + HMAC-SHA256
           ↓
┌──────────────────────┐
│     Telemedicine     │
│ Appointment / Doctor │
│ Patient / Medical    │
└──────────────────────┘
```

## 2.1. Phân định trách nhiệm API

| **API**                  | **Bên gửi**  | **Bên nhận** | **Mục đích**                                         |
| ------------------------ | ------------ | ------------ | ---------------------------------------------------- |
| Patient Confirmation     | Telemedicine | dentAI       | Đồng bộ thông tin bệnh nhân khi tiếp đón/xác nhận.   |
| AI Diagnosis             | dentAI       | Telemedicine | Gửi kết quả phân tích AI, hình ảnh và các phát hiện. |
| Diagnosis & Prescription | Telemedicine | dentAI       | Đồng bộ kết luận khám và đơn thuốc của bác sĩ.       |

## 2.2. Nguyên tắc giao tiếp

- RESTful API over HTTPS.
- Request body sử dụng JSON UTF-8.
- Tất cả API integration sử dụng prefix /api/v1/integrations/.
- Các API phải trả HTTP status code đúng theo quy định.
- Không truyền file ảnh dạng binary trực tiếp trong JSON; sử dụng URL HTTPS.

# 3\. Môi trường triển khai

| **Môi trường**  | **Base URL** | **Mục đích**                                            |
| --------------- | ------------ | ------------------------------------------------------- |
| Staging/Sandbox | TBD          | Phát triển và kiểm thử tích hợp, dùng dữ liệu mô phỏng. |
| Production      | TBD          | Môi trường vận hành thực tế.                            |

Base URL chính thức sẽ được hai bên thống nhất và cập nhật trước Giai đoạn 3. Không sử dụng localhost trong cấu hình tích hợp giữa hai hệ thống.

# 4\. Xác thực và bảo mật

Mọi request từ hệ thống gửi đến hệ thống nhận bắt buộc có Authorization và X-Signature. Các secret thực tế không được ghi trực tiếp trong source code hoặc tài liệu chia sẻ.

## 4.1. Header bắt buộc

```
Content-Type: application/json
Authorization: Bearer <API_KEY>
X-Timestamp: 2026-09-11T15:30:00Z
X-Signature: <HMAC_SHA256_SIGNATURE>
Idempotency-Key: <UNIQUE_REQUEST_ID>
```

## 4.2. HMAC-SHA256

Bên gửi tạo chữ ký từ timestamp và raw JSON body. Hai bên phải thống nhất chính xác cách serialize JSON trước khi tính chữ ký.

```
message = X-Timestamp + "." + RawJsonBody
Signature = HMAC-SHA256(message, SECRET_KEY)
```

Bên nhận thực hiện tính lại chữ ký bằng cùng SECRET_KEY và so sánh với X-Signature. Nếu chữ ký không hợp lệ, trả HTTP 403.

## 4.3. Timestamp và chống replay

- X-Timestamp được sử dụng để giới hạn thời gian hợp lệ của request.
- Bên nhận nên từ chối request có timestamp quá cũ hoặc quá xa thời gian hệ thống.
- Khoảng thời gian cho phép: hai bên thống nhất, đề xuất ±5 phút.
- Idempotency-Key được lưu để tránh xử lý trùng cùng một request.

# 5\. API Contract

## 5.1. Endpoint 1 – Tiếp nhận xác nhận bệnh nhân

| **Thuộc tính** | **Giá trị**                                               |
| -------------- | --------------------------------------------------------- |
| Method         | POST                                                      |
| Path           | /api/v1/integrations/patients/confirm                     |
| Sender         | Telemedicine                                              |
| Receiver       | dentAI                                                    |
| Mục đích       | Thông báo bệnh nhân đã được xác nhận/tiếp đón thành công. |

Request body:

```
{
  "patient_id": "7",
  "patient_code": "BN-1A2B3C4D",
  "name": "Nguyễn Văn A",
  "gender": "male",
  "birth_year": 1990
}
```

| **Field**    | **Type** | **Required** | **Quy định**                               |
| ------------ | -------- | ------------ | ------------------------------------------ |
| patient_id   | String   | Yes          | ID định danh hệ thống gốc.                 |
| patient_code | String   | Yes          | Mã bệnh nhân công khai/định danh tích hợp. |
| name         | String   | Yes          | Họ và tên đầy đủ.                          |
| gender       | String   | Yes          | male / female / other.                     |
| birth_year   | Integer  | Yes          | Năm sinh, ví dụ 1990.                      |

## 5.2. Endpoint 2 – Tiếp nhận hồ sơ chẩn đoán từ AI

| **Thuộc tính** | **Giá trị**                                        |
| -------------- | -------------------------------------------------- |
| Method         | POST                                               |
| Path           | /api/v1/integrations/ai-diagnoses                  |
| Sender         | dentAI                                             |
| Receiver       | Telemedicine                                       |
| Mục đích       | Gửi kết quả phân tích hình ảnh và phát hiện từ AI. |

Request body:

```
{
  "dental_case_id": 42,
  "patient": {
    "id": 7,
    "name": "Nguyễn Văn A",
    "patient_code": "BN-1A2B3C4D"
  },
  "images": [
    {
      "image_id": 101,
      "original_url": "https://cdn.example.com/images/101_orig.jpg",
      "annotated_url": "https://cdn.example.com/images/101_ann.jpg"
    }
  ],
  "detections": [
    {
      "tooth_fdi": "11",
      "mgi_level": 2,
      "match_score": 0.7823,
      "source": "ai"
    }
  ],
  "ai_diagnosis_text": "Phát hiện viêm lợi mức độ trung bình..."
}
```

| **Field**            | **Type**       | **Required** | **Quy định**                                |
| -------------------- | -------------- | ------------ | ------------------------------------------- |
| dental_case_id       | Integer        | Yes          | ID case chẩn đoán của dentAI.               |
| patient.id           | Integer/String | Yes          | ID bệnh nhân tương ứng.                     |
| patient.name         | String         | Yes          | Tên bệnh nhân.                              |
| patient.patient_code | String         | Yes          | Mã bệnh nhân.                               |
| images               | Array          | No           | Danh sách ảnh; URL phải truy cập qua HTTPS. |
| detections           | Array          | No           | Danh sách điểm/răng được phát hiện.         |
| tooth_fdi            | String         | No           | Mã răng theo chuẩn FDI, ví dụ 11, 21.       |
| mgi_level            | Integer        | No           | Mức độ chỉ số MGI.                          |
| match_score          | Float          | No           | Giá trị từ 0.0 đến 1.0.                     |
| source               | String         | No           | Nguồn phát hiện, mặc định ai.               |
| ai_diagnosis_text    | String         | No           | Nội dung mô tả/kết quả AI.                  |

## 5.3. Endpoint 3 – Tiếp nhận kết quả khám và đơn thuốc

| **Thuộc tính** | **Giá trị**                                   |
| -------------- | --------------------------------------------- |
| Method         | POST                                          |
| Path           | /api/v1/integrations/diagnoses/prescriptions  |
| Sender         | Telemedicine                                  |
| Receiver       | dentAI                                        |
| Mục đích       | Gửi kết luận chẩn đoán và đơn thuốc sau khám. |

Request body:

```
{
  "appointment_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "diagnosis": "Viêm lợi mức độ trung bình...",
  "prescription": "1. Paracetamol 500mg - Uống 2 viên/ngày..."
}
```

| **Field**      | **Type**    | **Required** | **Quy định**                  |
| -------------- | ----------- | ------------ | ----------------------------- |
| appointment_id | String/UUID | Yes          | UUID của lịch hẹn/phiên khám. |
| diagnosis      | String      | Yes          | Nội dung kết luận chẩn đoán.  |
| prescription   | String      | No/Nullable  | Đơn thuốc nếu có.             |

# 6\. Quy chuẩn response

## 6.1. Thành công

```
{
  "success": true,
  "code": 200,
  "message": "Data received successfully",
  "data": {
    "received_at": "2026-09-11T15:30:00Z",
    "reference_id": "REC_998231"
  }
}
```

## 6.2. Lỗi

```
{
  "success": false,
  "code": 422,
  "error": "VALIDATION_ERROR",
  "message": "Missing required field: appointment_id"
}
```

## 6.3. HTTP status và retry

| **HTTP**    | **Error code**      | **Ý nghĩa**                                   | **Retry**        |
| ----------- | ------------------- | --------------------------------------------- | ---------------- |
| 200 OK      | SUCCESS             | Xử lý thành công.                             | Không            |
| 201 Created | CREATED             | Tạo resource thành công nếu endpoint sử dụng. | Không            |
| 400         | BAD_REQUEST         | Request không hợp lệ.                         | Không            |
| 401         | UNAUTHORIZED        | API Key thiếu hoặc không hợp lệ.              | Không            |
| 403         | INVALID_SIGNATURE   | HMAC Signature không hợp lệ.                  | Không            |
| 422         | VALIDATION_ERROR    | Sai schema hoặc thiếu trường bắt buộc.        | Không            |
| 429         | RATE_LIMITED        | Vượt giới hạn request.                        | Theo Retry-After |
| 500         | INTERNAL_ERROR      | Lỗi hệ thống bên nhận.                        | Có               |
| 503         | SERVICE_UNAVAILABLE | Service tạm thời không sẵn sàng.              | Có               |

# 7\. Idempotency và chống ghi trùng

Mỗi request integration nên có Idempotency-Key duy nhất. Bên nhận lưu key và kết quả xử lý để khi cùng một request được gửi lại do timeout hoặc lỗi mạng, hệ thống không tạo dữ liệu trùng.

```
Idempotency-Key: AI-DIAG-42-20260911-001
```

- Nếu key chưa tồn tại: xử lý request và lưu kết quả.
- Nếu key đã tồn tại và payload giống nhau: trả lại kết quả đã xử lý.
- Nếu key đã tồn tại nhưng payload khác: trả lỗi để tránh dữ liệu không nhất quán.
- Ngoài Idempotency-Key, có thể dùng dental_case_id/patient_code/appointment_id làm khóa nghiệp vụ duy nhất tùy resource.

# 8\. Xử lý lỗi và cơ chế Retry

Bên gửi đặt HTTP timeout đề xuất 5 giây. Khi xảy ra timeout, lỗi kết nối hoặc nhận HTTP 5xx, bên gửi thực hiện tối đa 3 lần retry.

```
Request ban đầu
   ↓ timeout / 5xx
wait 2s → Retry #1
   ↓ tiếp tục lỗi
wait 4s → Retry #2
   ↓ tiếp tục lỗi
wait 8s → Retry #3
   ↓
Ghi log / chuyển trạng thái Failed
```

Không retry đối với 400, 401, 403 và 422 vì các lỗi này thường yêu cầu sửa request hoặc cấu hình xác thực.

# 9\. Quy định dữ liệu và lưu trữ ảnh

- URL ảnh phải sử dụng HTTPS.
- Không gửi binary image trực tiếp trong JSON integration.
- Định dạng ảnh hỗ trợ đề xuất: JPEG, PNG, WebP.
- Dung lượng ảnh tối đa: hai bên thống nhất trước khi triển khai Production.
- Nếu sử dụng object storage như MinIO/S3, cần thống nhất cơ chế URL public hoặc signed URL.
- Không đưa API Key, Secret Key hoặc thông tin xác thực vào URL.

# 10\. Logging và giám sát

- Log thời gian request, endpoint, HTTP status, latency và reference_id.
- Không ghi Secret Key hoặc Authorization token đầy đủ vào log.
- Có thể mask các trường dữ liệu nhạy cảm khi ghi log.
- Mỗi request nên có correlation/reference ID để hai bên đối chiếu khi lỗi.
- Theo dõi số lượng 4xx, 5xx, timeout và retry để phát hiện lỗi tích hợp.

# 11\. Kế hoạch triển khai

| **Giai đoạn**    | **Nhiệm vụ bên gửi**                                     | **Nhiệm vụ bên nhận**                                            | **Thời gian** |
| ---------------- | -------------------------------------------------------- | ---------------------------------------------------------------- | ------------- |
| 1\. Chuẩn bị     | Thống nhất danh sách API, API Key/Secret và Data Schema. | Khởi tạo Staging, chuẩn bị API Key/Secret và endpoint.           | Ngày 1–2      |
| 2\. Lập trình    | Code HTTP client, HMAC, retry, Idempotency-Key.          | Code endpoint, authentication, validation, database và response. | Ngày 3–7      |
| 3\. Staging Test | Gửi mock/test data, kiểm thử lỗi và retry.               | Kiểm tra payload, signature, lưu dữ liệu, log và response.       | Ngày 8–9      |
| 4\. Production   | Đổi Base URL/config sang Production, kiểm thử thực tế.   | Giám sát API, log, rate limit và downtime.                       | Ngày 10       |

# 12\. Checklist trước khi tích hợp

- ☐ Hai bên đã thống nhất Base URL Staging.
- ☐ Hai bên đã thống nhất API Key và Secret Key qua kênh bảo mật.
- ☐ Đã thống nhất schema của cả 3 endpoint.
- ☐ Đã thống nhất cách serialize Raw JSON để tạo HMAC.
- ☐ Đã thống nhất X-Timestamp và khoảng thời gian hợp lệ.
- ☐ Đã thống nhất Idempotency-Key.
- ☐ Đã thống nhất HTTP status và error code.
- ☐ Đã kiểm thử request thành công.
- ☐ Đã kiểm thử API Key sai/thiếu.
- ☐ Đã kiểm thử HMAC sai.
- ☐ Đã kiểm thử thiếu trường Required.
- ☐ Đã kiểm thử timeout và retry.
- ☐ Đã kiểm thử gửi trùng request.
- ☐ Đã kiểm thử URL ảnh HTTPS.
- ☐ Đã thống nhất log/reference ID.

# 13\. Quy trình phối hợp hai bên

1. Bên A và Bên B xác nhận API contract v1.0.
2. Hai bên trao đổi Base URL Staging và thông tin xác thực qua kênh bảo mật.
3. Hai bên triển khai endpoint/client song song.
4. Bên gửi tạo bộ test cases và mock payload.
5. Bên nhận xác nhận kết quả từng test case.
6. Hai bên sửa các lỗi phát hiện trong Staging.
7. Sau khi tất cả test case đạt, chốt phiên bản Production.
8. Thay đổi API contract sau khi chốt phải được ghi nhận bằng version mới.

# 14\. Quy tắc thay đổi API

- Không tự ý đổi tên field, kiểu dữ liệu hoặc endpoint sau khi contract đã được hai bên xác nhận.
- Thay đổi breaking change phải tăng version API, ví dụ /api/v2/...
- Thay đổi không phá vỡ tương thích nên được thông báo trước cho bên còn lại.
- Mỗi lần thay đổi cần ghi rõ: version, ngày thay đổi, người phụ trách và nội dung thay đổi.

**— HẾT TÀI LIỆU —**