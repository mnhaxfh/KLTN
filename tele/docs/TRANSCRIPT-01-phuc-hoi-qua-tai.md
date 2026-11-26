# TRANSCRIPT-01: phục hồi nhận âm thanh sau quá tải

## Hành vi và giới hạn

Mỗi publication có một receiver và một consumer. Hàng đợi giữ tối đa 30 giây
audio theo thời lượng nguyên nanosecond; batch đang xử lý nằm ngoài hàng đợi,
tối đa 100 ms/10 frame thông thường. Không chờ thêm frame để gom batch và không
đổi ngưỡng VAD, ngưỡng nhận dạng hoặc model. Frame lớn hơn cả giới hạn sẽ bị bỏ.

Khi đầy, receiver tiếp tục đọc nhưng bỏ phần **chưa nhận vào hàng đợi**. Audio
đã nhận vẫn được xử lý theo thứ tự. Khi hàng đợi giảm còn tối đa 15 giây,
receiver nhận lại audio mới trên cùng publication, không cần bật/tắt mic hoặc
vào lại phòng. Marker gián đoạn tách hai phía của khoảng bỏ; không nối chúng
thành một câu. Chỉ EOF, hủy đăng ký, ngắt kết nối hoặc shutdown mới kết thúc
handler. Không lưu PCM ra đĩa, không phát lại audio và không retry POST transcript.

Mỗi thế hệ handler/publication giữ một bản tổng hợp kích thước cố định:
`event_id`, `worker_id`, phiên bản tăng dần, speaker, mốc đầu/cuối, số frame,
tổng thời lượng bỏ, số đợt và trạng thái đã tiếp tục nhận. Nếu có nhiều đợt,
mốc đầu/cuối là khoảng bao phủ; không khẳng định toàn bộ khoảng đó bị mất.
Đây là cảnh báo **có thể thiếu**, không phải đo lường nội dung lời nói bị mất.

## API, quyền và hiển thị

- `POST /api/v1/calls/transcript-gaps`: dùng internal secret; kiểm tra phòng đã
  ghi nhận và tình trạng thu hồi. Sự kiện gắn cố định với phòng/worker/publication/
  speaker. Gửi lại cùng phiên bản không tạo bản trùng, phiên bản cũ không làm lùi
  trạng thái, nội dung xung đột trả 409. Khóa theo thứ tự room rồi event.
- `GET /api/v1/calls/{appointment_id}/transcript-view`: trả `segments` và `gaps`,
  gắn appointment/room, `Cache-Control: private, no-store`. Chỉ bệnh nhân của
  lịch hẹn và bác sĩ hiện được phân công có quyền đọc; không thêm quyền admin/lễ tân.
  Room yêu cầu phải thuộc lịch hẹn và đã được ghi nhận.
- `GET .../transcript` vẫn trả mảng như cũ. Bảng segment cũ chỉ gắn appointment;
  tham số room lọc metadata gián đoạn, không biến các segment cũ thành dữ liệu
  phân tách theo phòng. Xem lịch sử không truyền room sẽ lấy các cảnh báo của
  những phiên thuộc lịch hẹn đó.
- Cảnh báo ở transcript đang gọi và ngăn xem lại, kể cả khi đã phục hồi; bản sao
  clipboard chứa cảnh báo. Không thêm đoạn transcript giả. Lỗi tải dữ liệu phải
  hiện trạng thái chưa xác minh, không diễn giải thành transcript đầy đủ.
- Query gắn user/appointment/room và nhận AbortSignal. Không thêm polling thứ hai,
  không thay DOM/track video hoặc nháp kết luận. Component dùng `@app/ui`.

Reporter gửi snapshot tổng hợp, có timeout và backoff hữu hạn. Khi kết thúc,
handler chờ phần decode/HTTP đang sở hữu và tối đa hai lượt gửi metadata cuối.
Nếu backend vẫn mất kết nối, metadata **có thể chưa được lưu**; log có
`gap_report_failed`. Chưa có outbox bền vững cho metadata. Không có cảnh báo
không chứng minh transcript hoàn toàn đầy đủ. Log worker không chứa PCM,
nội dung tư vấn, HTTP body hoặc secret.

## Kiểm thử ngày 04/11/2026

### Bổ sung điều tra và kiểm chứng ngày 05/11/2026

Đã phân biệt hai nguồn sai số bằng dữ liệu/media giả:

1. Bộ phát cũ chạy cùng event loop với agent/STT. Độ trễ đưa PCM vào AudioSource
   có lúc làm mốc phát dự kiến lệch tới vài giây. Harness mới đặt mỗi bộ phát
   trong process riêng; vẫn phát chính phrase/leading silence cũ, cùng20ms/frame,
   cùng180giây mute, đúng năm segment và giữ nguyên assertion250ms theo mốc phát
   dự kiến. Mốc queue chỉ phục vụ chẩn đoán, không thay oracle để lấy xanh.
2. Trên PCM thực nhận, replay offline tái hiện ranh giới VAD muộn238,06ms so với
   onset xác định bằng đối chiếu waveform. Cộng69ms truyền/nhận làm lỗi media
   khoảng312ms. VAD xác nhận một đoạn có lời nói chưa đồng nghĩa ranh giới đầu
   của nó bám chính xác onset âm học. Probe riêng không thấy GIL khóa event loop
   trong model init/decode: độ trễ ticker lớn nhất khoảng6/14ms; không thêm prewarm
   hoặc thay dependency dựa trên giả thuyết này.

Bản sửa chỉ hiệu chỉnh metadata onset sau khi VAD đã xác nhận speech. Giữ tối
đa một giây waveform trong RAM, nhìn lại tối đa250ms từ ranh giới VAD. Ba cửa sổ
10ms liên tiếp có RMS vượt ngưỡng nền và nối tới đoạn đã xác nhận mới được chọn
làm tiền tố; tiếng bật ngắn, tiếng động tách bởi khoảng lặng và nền ổn định không
được kéo onset về trước. Nếu không có tiền tố rõ thì giữ ranh giới VAD. Không tạo
segment từ energy, không đổi mẫu audio gửi recognizer, ngưỡng VAD/STT, end_ts hoặc
timestamp lịch sử. Đây vẫn là ước lượng thời gian nhận, không phải sender capture PTS.

Kiểm chứng sau sửa:

- Worker52bài:50đạt,hai Media opt-in chạy riêng; model11onset lớn nhất8ms.
- Sáu bài onset mới gồm nền nhiễu, click, tiếng động rời, không có VAD segment,
  giới hạn RAM và ranh giới luồng. Bản cũ thất bại ở các kỳ vọng onset muộn;
  các guard không phát sinh speech vẫn được giữ.
- Ba Media E2E chuẩn liên tiếp đạt, mỗi lượt mute180giây và đủ5đoạn đúng speaker,
  không trùng: max80,153/95,527/134,086ms. Sau bổ sung giới hạn thời gian/dọn process
  của harness, một lượt chuẩn đầy đủ nữa đạt171,470ms; không nới assertion250ms.
- Media fault chạy lại đạt:36giây PCM,hai đoạn,một gap đã phục hồi,cùng publication,
  queue≤30giây. Ruff syntax/name cho worker/tests,mypy worker,Dockerbuild đạt.
- Backend/API/UI không đổi sau08f14a5; các kết quả62backend/43client/10browser phía
  dưới thuộc lượt trước. Chín bài gap/quyền/migration đã chạy lại đạt trên cùng
  phần backend. Không cộng các lượt lặp thành số test độc lập mới.

Các gate kỹ thuật về model/media/overflow hiện đạt để chuyển sang review bản sửa.
Chưa merge/dev/domain/deploy. Các thất bại cũ và log được giữ riêng; không khẳng
định đã có stack giải thích tuyệt đối lượt lịch sử chỉ lưu hai segment. Mất đoạn
trong harness cũ đã được thấy lại một lần sau rejoin; không được xóa khỏi báo cáo
hoặc nhận mọi mất đoạn trong production là do harness. Khi tích hợp và nghiệm thu
domain vẫn phải kiểm tra đủ segment, lỗi/gián đoạn, quyền và tài nguyên.

Các kết quả và tình trạng Draft trong phần tiếp theo là lịch sử trước bản sửa05/11.

Môi trường cách ly, dữ liệu/âm thanh tổng hợp; không gửi ra dịch vụ LLM.
Runtime image `airc-pr151-agent:local`: Python 3.11.18, livekit-agents 1.8.9,
livekit 1.1.21, sherpa-onnx 2.0.1, NumPy 2.4.6, SciPy 1.17.1, httpx 0.28.1.
Không thay dependency để đổi kết quả.

- Worker: 44 đạt, hai Media E2E opt-in được chạy riêng; 11 onset bằng model thật
  lớn nhất 248 ms trong bộ model/unit.
- Backend: 62 bài đạt gồm quyền, thứ tự, gap và migration; tám bài gap được chạy
  lại sau rà soát. Migration upgrade/downgrade/re-upgrade giữ kết luận/PDF cũ.
- Client: 43 bài đạt; browser: 10 bài đạt, gồm 375/768/1280 px, tải lại/copy,
  lỗi metadata, giữ video/track và nháp. Browser dùng fixture API/media, không
  thay cho nghiệm thu toàn bộ đăng nhập/cuộc gọi trên domain.
- Typecheck, lint Doctor và hai bản build Tele đạt. Vite còn cảnh báo chunk lớn.
- Bài quá tải E2E dùng LiveKit, Silero/Zipformer, HTTP và PostgreSQL thật: giữ
  decoder đầu tiên, phát 36 giây PCM, giải phóng rồi nói lại trên cùng publication;
  hai đoạn được lưu, một cảnh báo đã phục hồi, hàng đợi không vượt 30 giây.
  Đây là fault injection có kiểm soát; không chứng minh nguyên nhân của lượt
  lịch sử chỉ lưu hai segment mà chưa có stack.

**PR vẫn Draft:** bài Media E2E thông thường có các lượt vượt ngưỡng onset
250 ms dù lưu đủ năm đoạn. Chưa có ba lượt chuẩn liên tiếp đạt. Các số đo
chi tiết và log từng lượt được giữ riêng, không chọn riêng lượt xanh. Không đổi
fixture, mốc đo hay ngưỡng để che thất bại. Các thử nghiệm làm mượt clock/prewarm
chưa ổn định đã bị loại khỏi bản sửa. Sai số transport/scheduling và thời gian
nhận frame không đồng nghĩa timestamp capture của người nói.

Lượt cuối trên source/image chốt giữ mute 180 giây, lưu đủ năm đoạn nhưng
sai số so với mốc phát dự kiến lớn nhất 2.924,009 ms. Đối chiếu mốc thực sự đưa
mẫu có tiếng vào AudioSource cho thấy phần trễ phía publisher đóng góp đáng kể;
riêng sai số còn lại so với mốc queue của bệnh nhân vẫn 310,851 ms. Vì vậy chưa
thể quy toàn bộ thất bại cho publisher hoặc tuyên bố worker đạt ngưỡng 250 ms.

## Tích hợp và triển khai sau khi nghiệm thu

1. Đã đạt ba lượt Media E2E chuẩn liên tiếp và bài bổ sung sau sửa harness.
   Review lại diff mới/giới hạn onset trước khi merge; kết quả local không thay
   cho kiểm thử bản tích hợp hoặc nghiệm thu domain.
2. PDF `x2b3c4d5e6f7` và transcript gap `y3c4d5e6f7a8` đã gộp vào dev,
   cùng dựa trên `w1a2b3c4d5e6`. Bản tích hợp bổ sung merge revision
   `z4c5d6e7f8a9` có cả hai parent, chỉ hợp nhất lịch sử, không sửa dữ liệu hoặc
   hai migration gốc. Tiếp tục dùng `alembic upgrade head` với một head duy nhất.
   Bài `tests/test_transcript_gap_migration.py` kiểm tra nâng từ nền cũ, từng
   nhánh riêng và cả hai nhánh; tạo dữ liệu theo schema cũ thay vì model mới,
   kiểm tra kết luận/PDF và phiên bản PDF đã tồn tại được giữ nguyên.
3. Sau khi merge bản tích hợp vào dev, xác nhận một head, chạy lại hồi quy và
   migration trên DB khôi phục riêng, kiểm thử với SESSION/PDF; backup trước
   chuyển bản. Diễn tập downgrade/re-upgrade dùng DB tạm; không tự hạ schema
   production hoặc xóa transcript gap khi quay lui ứng dụng.
4. Triển khai migration/backend trước frontend mới rồi agent. Frontend mới
   cần endpoint view, agent mới cần endpoint gap. Đổi agent khi không còn cuộc gọi.
5. Nghiệm thu domain bằng dữ liệu demo: im lặng/mute 180 giây, hai speaker,
   rejoin, quá tải/phục hồi, reload/xem lại/quyền và log. Không sửa timestamp lịch sử.
6. Rollback cần đưa frontend/agent về phiên bản tương thích trước khi hạ backend;
   không xóa bảng gap khi còn cần đối chiếu hoặc ứng dụng mới còn chạy.

Đây chưa phải nghiệm thu chất lượng STT y khoa, xử lý IP public LiveKit,
chống trùng toàn bộ ingest hoặc cam kết không mất dữ liệu khi backend ngừng dài.
