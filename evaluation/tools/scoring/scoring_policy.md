# Bổ sung quy ước đánh giá ASR và SOAP

Phiên bản quy ước `tele-scoring-1.0`. Áp dụng khi bộ tham chiếu được rà soát và chốt cho thực nghiệm. Tài liệu này bổ sung [quy ước Giai đoạn 4](../phase4/scoring_policy.md) và giữ [phương pháp gán nhãn](../phase4/annotation_guide.md). Những thay đổi về cách tính điểm nằm ở công cụ chấm. Transcript, atomic facts và các snapshot vẫn phục vụ truy vết theo phiên bản đã lưu.

## 1. ASR

### Chuẩn hóa và đơn vị đánh giá

Dùng nguyên văn bản chép lời audio đã nghe và duyệt để tạo đầu vào chấm, gồm người chăm sóc ở track kỹ thuật `patient`. Lấy các đoạn theo thứ tự phát, ghép theo từng ca và vai, và giữ đủ cả hai track. Áp dụng cùng hàm chuẩn hóa cho reference và hypothesis. Nếu một bên không có nội dung, giữ cặp rỗng đó để tính phép chèn hoặc xóa. Đánh giá từng track ngăn phép đối sánh ghép từ của bác sĩ với từ của người bệnh.

- Tái sử dụng quy tắc Phase 4 cho Unicode NFC, chữ thường, dấu tiếng Việt, dấu câu, khoảng trắng, dấu số, đơn vị, chữ viết tắt, marker không phát âm và từ đệm.
- Với FDI, chỉ đổi cách đọc thành mã hai chữ số hợp lệ trong cụm có dấu hiệu nha khoa như “răng”, “răng số”, “răng vĩnh viễn” hoặc “mầm răng vĩnh viễn”. Nhận chuỗi có “và”, “đến”, hoặc dấu phẩy kèm khoảng trắng. Giữ thứ tự, từng số, các số lặp và từ nối có phát âm. “Răng một hai và hai hai” cho “răng 12 và 22”, còn “mầm răng vĩnh viễn một hai và hai hai” cho “mầm răng vĩnh viễn 12 và 22”.
- Dùng cách đọc số đếm thông thường ở vị trí FDI khi có từ “số” trong cụm, ví dụ “răng số mười hai”. Dừng chuyển đổi ở số không hợp lệ hoặc ngữ cảnh dễ lẫn với tuổi, thời gian, liều, đơn vị đo và số thập phân. “Răng một hai ngày” và “mất răng hai năm trước” giữ nguyên. Một cách đọc đơn lẻ tận cùng bằng “năm” chỉ đổi khi có từ “số” để tránh lẫn với thời lượng. Cách đọc mơ hồ thiếu cụm chỉ răng được giữ nguyên và có thể ghi nhận khi phân tích lỗi. Dãy có “đến” giữ các đầu mút phát âm. Công cụ không tự thêm các số nằm giữa.
- Tách WER bằng khoảng trắng sau chuẩn hóa, tức các tiếng chính tả tiếng Việt. CER dùng từng code point Unicode sau NFC và bỏ khoảng trắng. Ví dụ “đã đau” gồm 2 đơn vị WER và 5 đơn vị CER. Công cụ dùng căn chỉnh Levenshtein, ưu tiên nhiều cặp trùng nguyên dạng hơn khi có nhiều đường đi cùng chi phí, sau đó ưu tiên khớp, thay, xóa, chèn theo một thứ tự cố định.

### Công thức

```text
micro WER = Σ(S_từ + D_từ + I_từ) / Σ(N_từ tham chiếu)
micro CER = Σ(S_ký tự + D_ký tự + I_ký tự) / Σ(N_ký tự tham chiếu)
```

Cộng số phép sửa của từng cặp ca và vai trước khi chia. WER/CER có thể vượt 100% khi chèn nhiều. Với mọi chỉ số trong tài liệu, mẫu số bằng 0 trả về `null`, kèm số đếm.

### Dental Term Accuracy và FDI Accuracy

```text
Dental Term Accuracy = số lần xuất hiện thuật ngữ nha khoa đọc đúng / số lần xuất hiện tham chiếu
FDI Accuracy = số lần đọc đúng mã FDI / số lần xuất hiện FDI trong tham chiếu
```

Dental Term Accuracy gồm thuật ngữ bệnh lý, giải phẫu, thủ thuật, vật liệu hoặc thiết bị, thuốc và FDI. Báo cáo thêm phiên bản chỉ gồm thuật ngữ dạng chữ và báo cáo FDI riêng. Các hàng `clinical_context` và `clinical_quantity` vẫn có thể phân tích riêng. Đơn vị đếm là lần xuất hiện đã gắn span, kể cả từ xuất hiện trong câu hỏi hoặc lời đính chính được phát âm.

1. Lập danh mục trên bản chép lời audio đã duyệt rồi lưu vị trí ký tự nguyên văn, bề mặt và mã FDI chuẩn. Khi ghép lượt thành transcript track, dịch chuyển span theo đúng offset với khoảng trắng nối. Danh mục thuật ngữ Phase 4 chỉ chuyển thẳng khi bề mặt và vị trí đã đối chiếu được với bản audio. Khi lời nói thay đổi, lập danh mục riêng cho revision audio.
2. Đổi span tham chiếu sang khoảng token trên chính track đó. Một lần xuất hiện đúng khi tất cả token của nó khớp nguyên dạng và liên tiếp theo đường căn chỉnh WER. Với FDI so từng mã. Từ bị chèn ở giữa một thuật ngữ nhiều tiếng làm lần xuất hiện đó trượt.
3. Một token hypothesis chỉ được căn chỉnh với một token tham chiếu. Nếu cùng một thuật ngữ xuất hiện hai lần mà ASR chỉ nhận đúng một lần, chỉ ghi một hit. Xử lý trước các span tham chiếu chồng nhau và không đếm cùng nội dung hai lần trong một chỉ số. Công cụ từ chối span chồng của các mục được tính. Báo cáo FDI riêng là phân tích tập con.
4. Lưu kết quả từng lần xuất hiện, gồm span token của hai phía và cờ đúng/sai. DTA và FDI Accuracy đo độ bao phủ lần xuất hiện tham chiếu. Từ chèn thừa được phản ánh trong WER/CER. Một cách đọc chuẩn hóa hợp lệ vẫn phải phân biệt đúng các mã răng.

## 2. SOAP

### Mẫu số tham chiếu

Ba nhóm hiện có là 298 fact bắt buộc, 53 fact bổ sung đủ quy tắc phân vai của Tele và 15 fact bổ sung ngoài quy tắc phân vai. Chúng tạo thành 366 fact còn hiệu lực. Hai fact `superseded` được lưu để đối chiếu các lời đính chính. Số liệu trên chỉ mô tả revision hiện tại.

Khi chạy chính thức, Python đọc tập ca từ manifest trạng thái `frozen`, kiểm tra SHA-256 của transcript và fact, rồi đếm trực tiếp theo `status`, `required_final` và `role_eligible_tele`. Giữ nguyên các fact mang cờ bộ lọc câu hỏi, gồm 31 fact ở revision hiện tại. Mẫu số recall không đổi theo việc một fact có được truy xuất trong Live Scribe hay theo cách phân đoạn sau khi xem kết quả.

### Chấm nội dung, căn cứ và trường

- **Đơn vị dự đoán** là một nội dung lâm sàng độc lập. Một câu có nhiều ý độc lập cần tách. Giữ điều kiện và hệ quả cùng một đơn vị nếu tách chúng làm sai kế hoạch. Gộp các bản lặp ngữ nghĩa trong toàn bản nháp, ưu tiên đại diện ở đúng trường tham chiếu, rồi trường chuyên biệt thay vì trường kết luận, rồi thứ tự xuất hiện. Lưu mỗi bản lặp bằng `duplicate_of`.
- **Precision / Recall / F1 toàn văn.** TP là cặp đối sánh chính xác một-một với fact còn hiệu lực, bất kể trường. FP là các đơn vị dự đoán độc nhất còn lại theo bộ nhãn hiện hành. FN là fact còn hiệu lực chưa khớp. Precision = TP/(TP+FP), Recall = TP/(TP+FN), F1 = 2TP/(2TP+FP+FN). Cộng số đếm qua tất cả ca trước khi chia.
- **Recall fact bắt buộc** là số fact bắt buộc khớp chia cho số fact bắt buộc. **Recall theo contract Tele** dùng tất cả fact còn hiệu lực có `role_eligible_tele=true`, gồm nhóm bắt buộc và nhóm bổ sung đúng vai. Báo riêng recall của hai nhóm bổ sung.
- **Tỷ lệ thiếu căn cứ** là số đơn vị `unsupported` chia cho số đơn vị dự đoán độc nhất. Báo riêng số `distorted`, `supported_unlabeled` và phần giao với `outside_contract`. Thông tin khớp fact bổ sung ngoài quy tắc phân vai vẫn có thể nhận điểm nội dung và được đếm riêng theo contract.
- **Field Accuracy** là số cặp khớp có đúng trường Tele chính xác chia cho số cặp khớp toàn văn. Đánh giá đúng sai trường độc lập với quyết định nội dung. Một phát biểu trong `ket_luan` có căn cứ có thể khớp một fact ở trường chuyên biệt. Cách này ghi nhận nội dung đúng và lỗi đặt trường, nếu có.
- **Kết quả S/O/A/P.** Gộp `trieu_chung` và `tien_su` vào S; dùng `kham_lam_sang` cho O, `chan_doan_so_bo` cho A và `huong_dieu_tri` cho P. Báo số fact tham chiếu, TP/FP/FN và Precision/Recall/F1 cho từng nhóm. Chỉ tính TP theo nhóm khi cả trường dự đoán và trường tham chiếu thuộc cùng nhóm. Khi đặt sang nhóm khác, tính FP ở nhóm dự đoán và FN ở nhóm tham chiếu. Ghi riêng K cho `ket_luan` để không ép nội dung vào S/O/A/P. Một lỗi giữa hai trường của S vẫn ảnh hưởng Field Accuracy.

### Phân loại quyết định và lỗi

- `matched`. Cùng đối tượng, vị trí giải phẫu, mã răng, thời gian, phạm vi phủ định, mức chắc chắn, trạng thái thủ thuật và điều kiện. Nêu ID fact còn hiệu lực, đi kèm tối thiểu một lượt bằng chứng của fact. Sai trường được ghi bằng `wrong_field`, giữ điểm nội dung.
- `distorted`. Có thể xác định ý gốc nhưng một thuộc tính làm thay đổi ý nghĩa. Ví dụ “có thể viêm tủy” thành chẩn đoán chắc chắn, dùng số răng khác, biến dự kiến thành đã làm hoặc đưa giá trị đã đính chính vào kết luận. Ghi thuộc tính bị sai và lượt đối chiếu. ID fact so sánh cũng có thể là fact đã bị đính chính.
- `unsupported`. Không tìm thấy căn cứ cho đơn vị sau khi đối chiếu phạm vi hội thoại. Có thể lưu những lượt đã xem khiến người duyệt đi đến quyết định. Ví dụ thêm một đơn thuốc hoàn toàn không được nhắc đến.
- `supported_unlabeled`. Có bằng chứng rõ nhưng chưa có fact tương ứng trong bộ nhãn đã chốt. Lưu lượt nguồn và `coverage_gap`. Điểm khớp bộ nhãn hiện hành tính đơn vị này vào FP, còn tỷ lệ thiếu căn cứ thì không. Nếu phát hiện khoảng trống sau khi thực nghiệm bắt đầu, ghi vào sổ sai khác cho revision sau.
- `duplicate`. Cùng ý nghĩa với một đơn vị đã giữ và liên kết tới ID của đơn vị đó. Không cộng TP hoặc FP cho bản lặp. Với nhóm lỗi hoặc nội dung chưa có nhãn, vẫn nhận diện bản lặp trước khi đếm.
- `contract_status` là trục riêng gồm `eligible`, `outside_contract` hoặc `unknown`. Trạng thái dựa trên vai, phạm vi và căn cứ Tele. Một fact ngược vai có thể có bằng chứng đầy đủ. Trường đặt sai được đo riêng. Khi chưa có căn cứ để xác định vai nguồn, dùng `unknown`.

## 3. Công cụ đối sánh có người duyệt

1. Tạo ID ổn định cho từng đơn vị đầu ra và lưu đường dẫn tới trường/câu gốc. Cung cấp cho người gán nhãn hoặc LLM nguồn lời thoại đã xác nhận, mã fact tham chiếu và vai kỹ thuật. Khi đánh giá cả hai điều kiện, ẩn nhãn điều kiện khỏi người đề xuất đối sánh khi khả thi.
2. LLM chỉ đề xuất quyết định, lý do, lượt bằng chứng, loại lỗi và liên kết trùng theo [schema](soap_match.schema.json) và [prompt](matching_prompt.md). Lưu phiên bản prompt, model và tham số nếu có chạy. Trước khi dùng dịch vụ bên ngoài, thực hiện rà soát quyền riêng tư, điều khoản và phạm vi dữ liệu như ở các giai đoạn trước.
3. Người duyệt kiểm tra tách/gộp, vai, chính xác số FDI, phủ định, thời gian, điều kiện, căn cứ và tranh chấp một fact. Ghi `human_confirmed` cho quyết định đã đối chiếu hoặc `adjudicated` khi đã xử lý bất đồng. Lưu cả bản đề xuất và bản chốt dưới các phiên bản riêng. Các ví dụ kiểm thử chỉ dùng development và trường hợp giả lập. Trạng thái duyệt quyết định được lưu độc lập với trạng thái thẩm định nha khoa của tập tham chiếu.
4. Python đọc bảng đã lưu, kiểm tra tồn tại ID, trùng khớp một-một, vai tham chiếu, hash và số lượng đầu ra theo từng ca, rồi tính chỉ số. Mỗi ca phải có mục trong run inventory, kể cả bản nháp rỗng. Lưu chỉ số và đếm cùng hash của bảng quyết định.

## 4. Cố định điều kiện thực nghiệm

Dùng cùng phiên bản Tele, model/provider, prompt, tham số, trường Tele, bộ lọc, cấu hình cập nhật và điểm chốt bản nháp giữa điều kiện transcript chuẩn và transcript ASR. Giữ nguyên kịch bản và ngưỡng bắt buộc trước khi xem kết quả. Với cả hai điều kiện, lưu mã cấu hình, policy phân đoạn, vai, ID lượt, mốc và thứ tự dự kiến/gửi thực tế, cùng thời điểm chốt cuối. Tách khác biệt do lịch phát hoặc phân đoạn trong báo cáo. Khi nguyên lượt bác sĩ có nhận định và câu hỏi, giữ fact và dùng nhật ký phân đoạn để kiểm tra tác động của bộ lọc. Căn cứ để chấm nội dung luôn là transcript chuẩn đã chốt của cùng ca, kể cả khi điều kiện cung cấp cho Live Scribe là transcript ASR.