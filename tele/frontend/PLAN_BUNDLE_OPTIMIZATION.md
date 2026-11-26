# Kế hoạch tối ưu bundle Tele

**Trạng thái: đã triển khai và kiểm thử local ngày 15/10/2026; chờ xem thử trước khi tạo PR.**
Feature: `feature/tele-toi-uu-bundle`, rẽ từ `dev` tại
`81d7da1341a6d563100ffd625a1237c281e73ba0`.
Kết quả và phạm vi kiểm thử được ghi trong [báo cáo đối chiếu](BUNDLE_OPTIMIZATION_REVIEW.md).

## 1. Hiện trạng và mục tiêu

Lượt build local hạng mục 8 tại `cabd3ea` dùng Vite 8.2.1. Hai ứng dụng import
các trang trực tiếp từ `App.tsx`, nên mã cuộc gọi và xuất PDF có thể cùng đi vào
bundle tải ban đầu. Cần kiểm kê đồ thị bundle để xác định tỷ trọng từng thư viện.

| Bundle JavaScript chính | Sau minify, xấp xỉ | Gzip, xấp xỉ |
| --- | ---: | ---: |
| Tele staff | 2,34 MB | 656 kB |
| Tele bệnh nhân | 1,42 MB | 394 kB |

Build thành công; cảnh báo xuất hiện do chunk vượt ngưỡng 500 kB. Mục tiêu là
giảm lượng JavaScript cần tải/xử lý khi mở trang thường và chỉ tải chức năng
nặng khi dùng. Giữ nguyên route, quyền, SSO, dữ liệu, theme và giao diện đã duyệt.

## 2. Các bước thực hiện

| Bước | Công việc | Kết quả cần có |
| --- | --- | --- |
| 1 | Chốt SHA dev, build frozen lockfile; ghi size từng chunk, tổng JS tải ban đầu và Network khi mở lịch/tổng quan với cache rỗng | Bảng baseline staff/bệnh nhân, phân biệt minify/gzip và tổng JS với riêng entry |
| 2 | Dùng `React.lazy`/dynamic import cho các trang và `Suspense` tại vùng nội dung; tách trang lịch của bác sĩ/lễ tân theo role | Mở lịch không tải mã trang cuộc gọi; header/sidebar vẫn hiện, SSO không xuất hiện giao diện trung gian khác |
| 3 | Tải `html2canvas-pro` và `jspdf` trong thao tác lưu PDF; kiểm tra modal A4 có thể tách khỏi trang bệnh án | Mở lịch/bệnh án không tải thư viện xuất PDF; khi lưu có loading, lỗi thử lại và chặn bấm lặp |
| 4 | Giữ `useVideoCall` và LiveKit SDK trong cây import của trang gọi đã lazy-load; rà package export và component chung | Mở tổng quan/đặt lịch/lịch hẹn không tải SDK; vào cuộc gọi vẫn nhận track đúng |
| 5 | Đo lại rồi mới cân nhắc nhóm chunk dùng chung qua API Vite/Rolldown đang khóa | Tránh mã trùng, vòng import và một vendor chunk quá lớn; giữ một React/provider/store cho mỗi app |
| 6 | Kiểm tra tải chunk lỗi, reload đường dẫn sâu và cache của bản build mới/cũ | Có thông báo và thao tác tải lại rõ ràng; không tự reload làm mất bản nhập hoặc ngắt cuộc gọi |
| 7 | Build/lint, Docker và hồi quy năm role; đối chiếu Network/size với baseline | Báo cáo trước/sau, PR riêng vào dev sau khi xem thử local |

### Phạm vi file dự kiến

- `apps/doctor-admin-app/src/App.tsx`, `apps/patient-app/src/App.tsx`: các ranh
  giới tải trang. Guard kiểm tra role trước khi render nội dung lazy.
- `apps/doctor-admin-app/src/components/ConsultationReportA4Modal.tsx`: tải thư
  viện xuất PDF khi lưu, giữ kiểm tra ảnh đã tải đủ và upload có xác thực.
- Trang `VideoCallPage.tsx` và `hooks/useVideoCall.ts` của hai app: kiểm kê SDK
  và vòng đời media; không đổi quy trình cấp token hoặc nghiệp vụ cuộc gọi.
- `packages/ui/src/index.ts` và các component liên quan: chỉ sửa khi đồ thị
  bundle chứng minh import kéo thêm mã không cần thiết. Giữ API export công khai.
- Hai `vite.config.ts`: chỉ điều chỉnh chia chunk sau khi đã đo bước 2–4;
  dùng cấu hình tương thích Vite 8/Rolldown, kiểm tra bằng TypeScript/build.

SSO, layout, provider, locale/theme và phần khởi tạo phiên tiếp tục tải ở thời
điểm cần thiết. Không đặt một fallback toàn ứng dụng làm biến mất sidebar/header
mỗi lần đổi trang; dùng Skeleton/Message/Button của nền tảng PrimeReact hiện có.

## 3. Điều kiện hoàn tất

- Mục tiêu giảm ít nhất 30% tổng JavaScript gzip tải khi mở các trang thường,
  đo trên cùng môi trường với cache rỗng; ghi kết quả từng app và từng đường dẫn.
- Mục tiêu các chunk JS ban đầu dưới 500 kB sau minify. Kiểm kê tất cả chunk còn
  vượt ngưỡng; nếu thư viện chỉ tải theo nhu cầu vẫn vượt, ghi dung lượng/lý do và
  đánh giá riêng. Giảm file entry mà tổng tải ban đầu không giảm chưa đạt yêu cầu.
- Network chứng minh SDK LiveKit chưa được tải trước khi vào trang gọi;
  thư viện xuất PDF chưa được tải trước khi thao tác lưu PDF.
- Không tăng `chunkSizeWarningLimit` hoặc tắt cảnh báo để coi tối ưu đã hoàn tất.
- Đăng nhập/SSO/đăng xuất, quyền theo role, query cache/thông báo, reload đường
  dẫn sâu và menu mobile/focus/Escape tiếp tục đạt. Không nhấp nháy layout khi SSO.
- Cuộc gọi hai phía nhận audio/video, bật/tắt thiết bị, đóng trang/kết thúc nhả
  media; tải chunk chậm không tạo kết nối hoặc thiết bị trùng.
- PDF có ảnh riêng vẫn tạo, upload, tải qua backend; lỗi tải thư viện/ảnh giữ dữ
  liệu và cho thử lại. Kiểm tra ít nhất một phiếu có ảnh, không chỉ phiếu trống.
- Build/lint hai app và Docker frozen lockfile đạt; có bảng trước/sau ở cùng
  SHA/phiên bản dependency. Artifact Network/ảnh/trace chỉ lưu local.

## 4. Chia commit và bàn giao

1. Đo baseline, thêm ranh giới lazy-load các trang và trạng thái tải/lỗi.
2. Tách thư viện xuất PDF và kiểm tra cây import LiveKit.
3. Điều chỉnh chunk dùng chung nếu cần, kiểm thử và cập nhật báo cáo đối chiếu.

Thực hiện trên máy cá nhân trước. Sau khi kiểm thử đạt và xem giao diện, tạo PR
riêng vào dev; kiểm thử SHA dev sau merge rồi mới chuẩn bị main/server. Nếu có
hồi quy, revert commit tối ưu tương ứng; không cần migration hoặc đổi dữ liệu.

## 5. Tài liệu tham khảo

- [React: lazy và Suspense](https://react.dev/reference/react/lazy).
- [Vite: tối ưu tải chunk bất đồng bộ](https://vite.dev/guide/features.html#async-chunk-loading-optimization).
- [Vite: build.rolldownOptions](https://vite.dev/config/build-options.html#build-rolldownoptions).

Đã đối chiếu cấu hình với Vite 8.2.1/Rolldown 1.2.3 trong lockfile và kiểm thử
build Docker bằng frozen lockfile. Không đổi phiên bản dependency hoặc tăng
ngưỡng cảnh báo. Việc merge và triển khai server thực hiện sau khi duyệt local.
