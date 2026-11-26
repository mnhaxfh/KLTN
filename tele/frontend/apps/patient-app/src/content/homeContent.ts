// apps/patient-app/src/content/homeContent.ts
// Toàn bộ văn bản hiển thị trên Trang chủ đặt ở đây để dễ chỉnh sửa.
// Văn phong: trung tính, y tế. Không so sánh hơn kém, không cam kết kết quả.

export const HOME_CONTENT = {
  hero: {
    /** Tiêu đề dưới lời chào */
    heading: "Tư vấn nha khoa trực tuyến",
    /** 1-2 câu giới thiệu dịch vụ */
    body: "Dịch vụ khám và tư vấn nha khoa từ xa của Khoa Răng Hàm Mặt – Trường Đại học Y Dược, Đại học Quốc gia Hà Nội. Kết nối với bác sĩ chuyên môn mà không cần di chuyển đến phòng khám.",
    /** Nhãn nút chính */
    cta: "Đặt lịch tư vấn online",
    /** Alt text ảnh đội ngũ */
    teamImageAlt: "Đội ngũ bác sĩ Khoa Răng Hàm Mặt",
  },
  intro: {
    // TODO: thay bằng văn bản chính thức của Khoa
    heading: "Khám trực tiếp & trực tuyến",
    body: "Khoa Răng Hàm Mặt cung cấp dịch vụ thăm khám kết hợp giữa trực tiếp tại cơ sở và tư vấn qua nền tảng trực tuyến. Bác sĩ tiếp nhận thông tin, xem xét hình ảnh và phản hồi trong khung giờ làm việc.",
    examImageAlt: "Khám nha khoa tại phòng khám",
  },
} as const;
