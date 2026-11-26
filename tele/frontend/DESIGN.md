# DESIGN.md — Design System (Patient App & Doctor/Admin App)

> Agent PHẢI đọc file này trước khi viết bất kỳ giao diện nào.
> Ảnh tham chiếu nằm ở `docs/design-refs/` (xem mục 8).
> Mã màu dưới đây là giá trị ước lượng từ ảnh tham chiếu — chỉnh lại bằng eyedropper nếu cần.

> Nền tảng hiện tại: component chung trong `@app/ui` đã dùng PrimeReact,
> theme/token và tiếng Việt theo dentAI. Áp dụng `UI_FOUNDATION.md` cho các
> component này; các bố cục/tông legacy bên dưới tiếp tục chuyển theo từng role.

## 1. Cảm giác tổng thể

Y tế, đáng tin cậy, sạch, thoáng, hiện đại. Nhiều khoảng trắng, chữ nhỏ gọn rõ ràng,
card trắng trên nền xám/lavender rất nhạt. Không rườm rà, không gradient loè loẹt,
không đổ bóng nặng. Mỗi màn hình chỉ có MỘT hành động chính nổi bật.

## 2. Hai "tông" cho hai app (dùng chung cấu trúc token, khác giá trị `--primary`)

| | Doctor/Admin App | Patient App |
|---|---|---|
| Tham chiếu | `docs/design-refs/doctor-admin-zendenta.png` | `docs/design-refs/patient-alea.png` |
| Cảm giác | Dashboard dày thông tin, chuyên nghiệp | Mềm mại, thân thiện, mobile-first |
| Bố cục | Sidebar trái + header + tabs gạch chân | Bottom nav (mobile) / sidebar gọn (desktop) |
| Primary | Xanh dương `#3B5BDB` | Xanh dương `#3D4CF9` |
| Nền trang | `#F6F7F9` | `#F8F9FF` (kèm gradient xanh nhạt ở header: `#EEF0FF` → trong suốt) |

## 3. Design tokens (CSS variables cho shadcn — mỗi app đặt riêng `--primary`)

```css
:root {
  --background: /* nền trang, xem bảng trên */;
  --foreground: #1F2430;
  --card: #FFFFFF;
  --card-foreground: #1F2430;
  --muted: #F1F3F6;
  --muted-foreground: #6B7280;
  --border: #E5E7EB;
  --input: #E5E7EB;
  --ring: /* = primary, độ mờ 30% */;
  --primary: /* theo app */;
  --primary-foreground: #FFFFFF;
  --primary-soft: /* primary nhạt ~10%: nền chip chọn, nền item sidebar active */;

  --success: #10B981;  /* Done, confirmed */
  --warning: #F59E0B;  /* Pending */
  --danger:  #EF4444;  /* Cancelled, lỗi */
  --info:    #3B82F6;

  --radius: 0.625rem;  /* 10px: card, input, button */
}
```

Quy tắc dùng màu:
- Trạng thái (Done/Pending/Cancelled) luôn là **chữ màu + icon nhỏ** hoặc badge nền nhạt, KHÔNG dùng khối màu đặc.
- Item đang chọn (sidebar, ngày, giờ): nền `--primary-soft` + viền/chữ `--primary`.

## 4. Typography

- Font: **Inter** (hỗ trợ tiếng Việt tốt). Có thể dùng Be Vietnam Pro cho Patient App nếu muốn mềm hơn.
- Cỡ chữ: tiêu đề trang 20–24px semibold; tiêu đề card 16px semibold; nội dung 14px; nhãn phụ/caption 12px.
- Nhãn trường dữ liệu (kiểu CONDITION, TREATMENT, DENTIST): 11–12px, IN HOA nhẹ, màu `--muted-foreground`.
- Không dùng quá 3 cỡ chữ trên một card.

## 5. Spacing, hình khối

- Thang spacing: 4 / 8 / 12 / 16 / 24 / 32. Không dùng giá trị lẻ ngoài thang này.
- Card: nền trắng, viền 1px `--border`, bo `--radius`, padding 16–20px, shadow gần như không có.
- Nút chính: nền `--primary`, chữ trắng, cao 36–40px, bo `--radius`. Nút phụ: viền `--border`, nền trắng.
- Input: cao 40px, viền `--input`, focus: viền `--primary` + vòng `--ring`.
- Chip chọn giờ/ngày (Patient App): bo tròn đầy đủ hoặc 8px, trạng thái chọn dùng `--primary-soft` + viền `--primary`.
- Tab: gạch chân `--primary` ở tab đang chọn, chữ các tab còn lại `--muted-foreground`.
- Icon: `lucide-react`, nét 1.5–2px, cỡ 16–20px.

## 6. Bố cục theo app

**Doctor/Admin App:** sidebar trái cố định (logo trên cùng, nhóm menu có nhãn nhóm nhỏ viết hoa, mục active có nền `--primary-soft`),
header trên cùng (breadcrumb + ô tìm kiếm + avatar), nội dung dùng card, dữ liệu dạng timeline/bảng gọn.

**Patient App:** header có lời chào + gradient xanh nhạt, lịch/ngày dạng chip tròn, thẻ "Hôm nay" nổi bật,
điều hướng dưới (Lịch hẹn, Chat AI, Hồ sơ…) trên mobile.

## 6c. Màn hình khám bệnh (Doctor)

- Khung dùng `@app/ui` trên PrimeReact 10.9.9 và token/theme Lara của dentAI theo
  `UI_FOUNDATION.md`. Tailwind dùng cho bố cục/utility; không thêm bộ component hay
  màu thô. Heading màn khám dùng font body Inter. CSS tăng tương phản theo token
  cho chữ trạng thái, nền mềm và viền điều khiển; viền card chỉ mang tính phân cách.
- Desktop >=1280px: trái/phải khoảng 55/45. Trái gồm trạng thái/thời gian, video
  16:9 với self-view và điều khiển. Phải có các tab
  [Trợ lý AI | Hồ sơ cũ | Hồ sơ hiện tại], mỗi tab cuộn riêng; kết luận nằm ngoài vùng cuộn.
- Tablet 768–1279px: video cao tối đa 38dvh; dọc xếp chồng, ngang dùng hai cột.
  Sidebar có sẵn mặc định thu gọn trên route cuộc gọi, vẫn cho phép bác sĩ mở lại.
  Kết luận giữ ở đáy vùng tabs. Không cuộn ngang trang.
- Mobile <768px: mặc định chế độ Video. Nút "Thu nhỏ video" chủ động chuyển sang
  Đọc hồ sơ, video hiện thành PiP 136px, 16:9; không tự chuyển chế độ. PiP kéo bằng
  pointer, giới hạn viewport/safe-area và tránh vùng điều khiển/kết luận, thả để
  bám góc gần nhất. Có nút đổi góc dùng bàn phím; chạm PiP hoặc "Xem video" để trở lại.
  Self-view vẫn nằm trong video; mic/camera/kết thúc gọi luôn có thể truy cập.
  Dùng drawer sẵn có của app shell.
- DOM video, ref, srcObject và track giữ nguyên khi đổi tab/breakpoint/chế độ;
  chỉ đổi vị trí bằng CSS, không portal, re-key hoặc tạo cây video khác.
- Hồ sơ hiện tại mở đầu bằng thẻ bệnh nhân mở sẵn ở mọi kích thước, gồm họ tên,
  giới, tuổi, ngày sinh, điện thoại, địa chỉ và lý do khám. Chỉ khi `medical_history`
  có nội dung mới hiện ghi chú tiền sử và nút đọc toàn văn. Ảnh AI của lịch hẹn
  hiện tại nằm bên dưới thẻ, với trạng thái tải, lỗi và thử lại riêng.
- Trợ lý AI: một khối "AI tóm tắt", chỉ render nhóm/dòng có nội dung; AI rỗng
  không có heading/thẻ trống, chỉ một dòng nhỏ "AI đang lắng nghe…" cùng trạng thái.
  Mỗi dòng có "Chèn", mỗi nhóm có sửa/khóa; khóa biểu thị bằng icon, không tô nền.
  Nội dung mới được highlight mềm khoảng 2 giây, khác trạng thái khóa; tôn trọng
  reduced motion. Không hiển thị confidence khi draft không cung cấp.
  "Nội dung cuộc gọi" nằm trên AI tóm tắt, có thể thu gọn và chỉ tự cuộn khi
  bác sĩ đang ở cuối. Thẻ AI tóm tắt chỉ trình bày nội dung bản nháp lâm sàng.
  Nút "Dùng toàn bộ gợi ý" ở thẻ AI và phần kết luận chèn mọi dòng có nội dung
  của sáu nhóm vào cuối bản nháp kết luận của ca hiện tại. Nếu bản nháp sau khi
  chèn vượt giới hạn 10.000 ký tự, giữ nguyên nội dung và báo bác sĩ rút gọn.
- Hồ sơ cũ: đếm và hiển thị các hồ sơ ngoài ca hiện tại, được phép đọc và đã
  có kết luận của bác sĩ. Timeline sắp mới nhất trước và mở sẵn hồ sơ gần nhất.
  "Có N ảnh" mở riêng ảnh của hồ sơ được chọn, ngay trong tab Hồ sơ cũ. Nút so sánh
  trong Hồ sơ hiện tại dùng mọi ảnh hợp lệ từ hồ sơ trước mà bác sĩ được phép đọc,
  kể cả hồ sơ chỉ có ảnh AI.
- Ảnh răng: lưới 3 cột desktop, 2 cột tablet/mobile. Ghi "Phân tích lúc dd/MM/yyyy HH:mm" từ
  analyzed_at/pushed_at, không gọi là ngày chụp. Confidence tổng thể chỉ hiện khi
  có dữ liệu; match_score ghi "Khớp". Không tự tạo bounding box hay ảnh gốc.
  Viewer modal desktop/toàn màn hình mobile có zoom/pan, bàn phím, focus trap,
  Esc, trả focus và dòng trạng thái/thời gian gọi nhận qua props. So sánh chọn
  hồ sơ/ảnh trước có sẵn, hai khung cùng chiều cao, xếp chồng trên mobile;
  không khẳng định cùng góc chụp. Chưa có overlay toggle cho tới khi có dữ liệu.
- Kết luận luôn thuộc ca hiện tại, textarea 2–8 dòng, nút lưu/xem A4 ngoài vùng
  cuộn nội dung. Bản nháp dài hơn giới hạn lưu vẫn sửa được, có lỗi cạnh ô nhập
  và khóa nút lưu tới khi rút gọn. Mobile mặc định là thanh thu gọn gồm tiêu đề, trạng thái nháp,
  "Lưu & hoàn tất" và nút mở. Mở thành bottom sheet tại chỗ có focus trap,
  Esc/nút/handle để đóng, trả focus, khóa nền; dùng visualViewport, 100dvh và
  safe-area để tránh bàn phím. Chỉ một vùng polite cho trạng thái nháp/lưu.
  Xác nhận trước hành động gộp lưu kết luận, kết thúc phòng và trở về lịch hẹn.
  Chỉ rời trang khi đã xác minh lưu và trạng thái phòng; lỗi kết thúc sau lưu phải
  giữ kết luận đã lưu và cho thử lại riêng bước kết thúc.
- Nháp kết luận chỉ localStorage theo userId + appointmentId, chỉ text/timestamp,
  hết hạn 24 giờ, xóa khi lưu thành công/đăng xuất. Reload hiện nút
  "Khôi phục bản nháp lúc HH:mm" và bỏ nháp; không tự ghi đè kết luận server.
- Mỗi vùng có skeleton, rỗng kèm hướng dẫn, lỗi kèm retry, dữ liệu; ngoại lệ AI
  rỗng ẩn nội dung như trên. A4 không tạo lời khuyên hay thông tin cơ sở mẫu.
  Vùng bấm >=44px, input >=16px, tab hỗ trợ arrow/Home/End và focus ring token.

## 7. Quy tắc BẮT BUỘC cho agent

1. **Cấm** dùng class màu Tailwind thô (`bg-blue-600`, `text-gray-500`, `border-gray-300`…). Chỉ dùng token: `bg-primary`, `text-muted-foreground`, `border-border`, `bg-card`…
2. **Cấm** tự đặt padding/gap lệch thang spacing ở mục 5.
3. Chỉ dùng component từ `@app/ui` (Button, Input, Card, Badge, Dialog, Tabs, ChatBubble…). Cần component mới → thêm vào `packages/ui` trước, rồi mới dùng.
4. Mọi trang phải có đủ 4 trạng thái: loading (skeleton), rỗng (có hướng dẫn), lỗi (có nút thử lại), có dữ liệu.
5. Responsive: Patient App thiết kế mobile trước; Doctor/Admin App ưu tiên desktop nhưng không vỡ ở 768px.
6. Không đổi logic API/hook khi chỉ sửa giao diện.
7. Hỗ trợ độ dài chữ tiếng Việt (nhãn dài hơn tiếng Anh ~20%): không cố định chiều rộng nút/nhãn.
## 7b. Quy tắc mobile (BẮT BUỘC, áp dụng cho cả 2 app)

- Viết class mobile trước, rồi mở rộng bằng `md:` / `lg:`. Kiểm tra ở 375px, 768px, 1280px.
- Không bao giờ có thanh cuộn ngang ở toàn trang.
- Vùng bấm tối thiểu 44x44px. Input dùng font-size 16px trở lên (tránh iOS tự zoom khi focus).
- Chiều cao toàn màn hình dùng `100dvh`, không dùng `100vh`. Chừa safe-area ở thanh dưới (`env(safe-area-inset-bottom)`).
- Patient App: điều hướng dưới (bottom nav) trên mobile; từ `md:` trở lên chuyển sang sidebar gọn.
- Doctor/Admin App: nếu menu có ≤ 4 mục thì dùng bottom nav như Patient App; nhiều hơn thì dùng drawer (nút menu ở header).
- Bảng nhiều cột -> chuyển thành danh sách thẻ (card list) trên mobile.
- Dialog -> bottom sheet (trượt từ dưới lên) trên mobile.
- Form: 1 cột trên mobile, nút chính cố định ở đáy hoặc full-width.
- Chat: ô nhập dính đáy, không bị bàn phím che; tin nhắn cuộn trong vùng riêng.
## 8. Ảnh tham chiếu (đặt trong `docs/design-refs/`)

- `doctor-admin-zendenta.png` — dashboard bệnh nhân: sidebar, tabs, timeline hồ sơ, trạng thái Done/Pending.
- `patient-alea.png` — lịch đặt hẹn: lịch tháng, chip chọn giờ, màu xanh dương nhạt, thẻ phiên hôm nay.
- Chỉ lấy **bố cục, mật độ, cách dùng màu**. Không sao chép logo, tên, nội dung của ảnh.
