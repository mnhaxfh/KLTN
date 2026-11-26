# Đối chiếu tối ưu bundle Tele

Ngày kiểm thử: 15/10/2026. Nhánh: `feature/tele-toi-uu-bundle`.
Baseline: `dev` tại `81d7da1341a6d563100ffd625a1237c281e73ba0`.
Đã hoàn tất triển khai và kiểm thử trên máy cá nhân; chưa tạo PR hoặc deploy.

## 1. Thay đổi

- Tải từng trang theo nhu cầu bằng `React.lazy`, giữ kiểm tra quyền ở ngoài trang.
- Đặt `Suspense` và vùng xử lý lỗi trong nội dung; sidebar, header, tài khoản và
  thông báo tiếp tục hiển thị. SSO, provider và kho trạng thái vẫn tải ban đầu.
- Chỉ tải `html2canvas-pro`/`jspdf` sau khi bấm lưu PDF. Giữ kiểm tra ảnh sẵn sàng,
  khóa thao tác lưu lặp, xác thực upload/download và thông báo lỗi.
- Khi import thư viện PDF thất bại, lần bấm lưu tiếp theo có thể thử lại đúng URL
  chunk PDF cùng origin với query mới; không tự tải lại trang hoặc ngắt cuộc gọi.
- Gom riêng mã `livekit-client` bằng `build.rolldownOptions.output.codeSplitting`.
  SDK vẫn chỉ nằm trong cây import của trang gọi.

Modal A4 vẫn được import cùng trang bệnh án/cuộc gọi: phần giao diện này nhỏ,
trong khi hai thư viện xuất PDF đã được tách. Không đổi API, dữ liệu, route,
quy trình cấp token, theme hoặc phiên bản dependency.

## 2. Số đo trước/sau

Mỗi dòng là tổng **tất cả file JavaScript thực sự tải** khi mở đường dẫn trong
context Chrome mới, cache rỗng. Dùng bản production trước/sau, cùng lockfile,
Node 26.8.1, pnpm 11.21.0, Vite 8.2.1 và Rolldown 1.2.3.

Các response API trong phép đo được mô phỏng cố định để so sánh cùng trạng thái
trang; kiểm thử tích hợp với backend thật được chạy riêng. Gzip là tổng kết quả
`gzipSync` trên byte của từng file mà Network ghi nhận, không phải thời gian tải
hay dung lượng truyền HTTP đo được. Đơn vị kB = 1.000 byte, làm tròn một chữ số.

| Vai trò / đường dẫn | JS trước → sau (kB) | Gzip trước → sau (kB) | Giảm gzip |
| --- | ---: | ---: | ---: |
| Bác sĩ `/appointments` | 2.342,4 → 921,0 | 652,8 → 272,7 | 58,2% |
| Bác sĩ `/schedule` | 2.342,4 → 782,5 | 652,8 → 232,5 | 64,4% |
| Bệnh nhân `/` | 1.427,5 → 693,3 | 392,3 → 206,7 | 47,3% |
| Bệnh nhân `/book` | 1.427,5 → 847,2 | 392,3 → 250,5 | 36,1% |
| Bệnh nhân `/appointments` | 1.427,5 → 826,9 | 392,3 → 244,4 | 37,7% |
| Lễ tân `/receptionist/schedules` | 2.342,4 → 1.079,1 | 652,8 → 314,2 | 51,9% |
| Admin `/receptionist/schedules` | 2.342,4 → 1.079,1 | 652,8 → 314,2 | 51,9% |

Tất cả đường dẫn đo đều vượt mục tiêu giảm 30%. Các trang này không tải SDK
LiveKit hoặc thư viện xuất PDF. Chunk lớn nhất sau tối ưu là `livekit`,
488.765 byte; toàn bộ chunk JS dưới 500.000 byte. Tổng JS của một trang vẫn có
thể lớn hơn 500 kB vì trang tải nhiều chunk. Không tăng `chunkSizeWarningLimit`.

## 3. Kết quả kiểm thử local

| Hạng mục | Kết quả |
| --- | --- |
| Dependency | `pnpm install --frozen-lockfile` đạt, lockfile không đổi |
| TypeScript/lint/build | Hai app đạt TypeScript, lint và build production; không còn cảnh báo chunk lớn |
| Docker | Hai Dockerfile hiện có build đạt với Node 22 và frozen lockfile; Nginx mở trang/đường dẫn sâu, asset 200; asset cũ không tồn tại trả 404; API riêng trả 401 khi thiếu xác thực |
| Năm vai trò | Đăng nhập thật, SSO, trang được phép, chặn trang sai role, hồ sơ trong menu, đăng xuất hai hệ thống, sidebar mobile, focus/Escape đạt |
| Thông báo/cache | Bác sĩ thấy cả nguồn dentAI và Tele; chuyển qua lại bằng thông báo và trạng thái đã đọc dùng chung đạt với hai backend thật |
| Chunk chậm/lỗi | Header/sidebar còn hiển thị; hiện trạng thái tải/lỗi; không tự reload; đổi route xóa lỗi cũ; nút tải lại khôi phục sau khi mạng hoạt động |
| Guard trước import | Lễ tân mở URL cuộc gọi bị chuyển về lịch, không tải chunk trang gọi/SDK |
| Tải trang gọi chậm | Chưa mở camera/mic, chưa tạo PeerConnection hoặc tự join khi chunk đang tải; sau tải vẫn chờ thao tác người dùng |
| LiveKit | Hai phía bác sĩ/bệnh nhân kết nối LiveKit local thật, nhận audio/video từ thiết bị giả lập; bật/tắt mic-camera, panel, PiP mobile, kết thúc hai phía và nhả media đạt |
| PDF lỗi mạng | Chặn tải thư viện lần đầu, giữ nguyên phiếu, bấm lưu lại thành công; khóa lưu/đóng khi đang lưu; chỉ có một upload |
| PDF qua backend thật | Ảnh tổng hợp được đọc qua Tele → dentAI có xác thực; tạo PDF có ảnh, upload vào MinIO local, bác sĩ và bệnh nhân tải cùng file 186.523 byte; không đăng nhập trả 401 |

Ảnh, Network, JSON kết quả và script kiểm thử môi trường nằm trong thư mục local
`.production-smoke/` và `output/` được Git bỏ qua; không đưa tài khoản, vé SSO,
token hoặc ảnh kiểm thử vào commit.

## 4. Giới hạn và triển khai sau khi duyệt

- Kiểm thử trình duyệt dùng Chrome trên Windows; chưa xác nhận Safari/Firefox.
- LiveKit được kiểm thử local bằng thiết bị giả lập, không thay thế kiểm thử NAT,
  firewall và camera/microphone thật khi triển khai server.
- Cơ chế thử lại PDF dựa vào URL lỗi chunk mà Chrome cung cấp. Nếu trình duyệt
  không cung cấp URL hoặc asset của bản cũ đã bị xóa, người dùng vẫn thấy lỗi và
  có thể đóng phiếu; chưa cam kết khôi phục import mà không tải lại trong mọi lỗi
  dependency/trình duyệt. Không tự reload hoặc tự retry vô hạn.
- Kịch bản lỗi chunk và asset cũ được mô phỏng/kiểm tra local; khi triển khai cần
  kiểm tra thêm một tab đang mở bản cũ qua reverse proxy thực tế.
- Không có migration hoặc thay đổi cấu hình backend. Sau khi xem thử: tạo PR vào
  dev, kiểm tra SHA dev sau merge, rồi mới chuẩn bị main/server.
- Khi cần quay lại, dùng image frontend trước đó hoặc revert các commit tối ưu
  rồi build lại; không có thay đổi dữ liệu cần hoàn tác.

## 5. Đối chiếu kế hoạch

Các bước 1–7 trong [kế hoạch](PLAN_BUNDLE_OPTIMIZATION.md) đã được triển khai và
kiểm thử local. Mục tiêu tải trang, chia chunk, PDF và LiveKit đều đạt trong phạm
vi nêu trên. Bước xem thử/PR/merge/deploy còn chờ thực hiện sau khi người dùng duyệt.

Tham chiếu kỹ thuật:

- [React: lazy](https://react.dev/reference/react/lazy).
- [Vite: tối ưu tải chunk bất đồng bộ](https://vite.dev/guide/features.html#async-chunk-loading-optimization).
- [Vite: cấu hình Rolldown](https://vite.dev/config/build-options.html#build-rolldownoptions).
- [Rolldown: nhóm chunk](https://rolldown.rs/reference/OutputOptions.codeSplitting).
