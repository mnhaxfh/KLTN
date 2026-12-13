# Kết quả thực nghiệm Tele–DentAI

| Bằng chứng | Kết quả và phạm vi |
| --- | --- |
| [E1 — ASR](e1-official-001/metrics.json) · [theo ca](e1-official-001/per_case_metrics.csv) | 30/30 ca. WER 9,74%, CER 8,35%, DTA 71,09% và FDI 60,00%. Dữ liệu audio TTS. |
| [E2/E3 — chạy Live Scribe](scribe-official-001/provider_request_summary.json) · [grounding](scribe-official-001/grounding_summary.json) · [thời gian](scribe-official-001/timing_summary.json) | 30 ca mỗi điều kiện, Gemini-only. E2 dùng transcript chuẩn, E3 dùng ASR. Các lần từ chối grounding đếm theo thao tác. |
| [Chấm SOAP cuối](adjudication-final-v1/metrics_summary.json) · [theo ca](adjudication-final-v1/per_case_metrics.csv) · [theo trường](adjudication-final-v1/per_tele_field_metrics.csv) | F1 E2 69,28%, E3 66,02% trên 366 fact còn hiệu lực. Schema đúng và grounding hợp lệ là bằng chứng kỹ thuật. Độ đúng nội dung được đối chiếu riêng với fact. |
| [Baseline 4.3](tele-functional-4.3-v1/test_summary.json) · [P0 hồi quy](p0-regression-r1/test_cases_before_after.csv) | 29/30 ban đầu, 30/30 sau hồi quy. PDF-05 đạt trong Windows harness. |
| [INT-01-r1 và CONC-01](p0-integration-r1/test_summary.json) · [tranh chấp lịch](p0-integration-r1/concurrent_booking_summary.json) | r1 Gemini 503, 16/20 bước đạt và luồng nhập tay hoàn tất. CONC-01 đạt cả 5 lượt pool ứng dụng sau lượt harness ban đầu có 57 lỗi DB. |
| [INT-01-r2](p0-integration-r2/integration_timeline.csv) | 20/20 bước trên một lịch với Groq fallback, dùng API, LiveKit SDK và Chrome. |
| [LAT-UI-01](ui-latency-r1/latency_summary.json) · [mẫu đo](ui-latency-r1/ui_latency_samples.csv) | 5 ca, 15 batch hợp lệ. Trung vị 4,087 s và P95 5,485 s từ commit transcript đến DOM, dùng Groq. Yêu cầu gốc chưa đặt ngưỡng. |
| [Ma trận P0.7](requirements-traceability-r1/requirements_traceability.md) · [CSV](requirements-traceability-r1/requirements_traceability.csv) | 60 dòng theo phạm vi, gồm Pass, Fail, Partial và Not tested. |

## Đối chiếu và tái lập

- [Manifest](manifest.json) ghi nguồn và mã SHA-256. [CHECKSUMS.sha256](CHECKSUMS.sha256) dùng tại thư mục evaluation. Mã nguồn Tele nằm cùng repo. [Bộ chấm](tools/scoring/score_saved.py) và [quy ước](tools/scoring/scoring_policy.md) tính điểm ngoại tuyến.
- Chạy kiểm thử bộ chấm từ thư mục evaluation/tools bằng hai lệnh sau.

~~~sh
python -B -c "import sys, unittest; sys.path.insert(0, 'phase4'); result = unittest.TextTestRunner().run(unittest.defaultTestLoader.discover('scoring', 'test_*scoring.py')); sys.exit(not result.wasSuccessful())"
python -B phase6-v1/test_span_adapter.py --dataset .
~~~

- Các bảng dùng mã ca và số liệu. Transcript, audio, bản ghi chi tiết của nhà cung cấp, log hạ tầng và đầu vào riêng của bộ chấm được lưu ngoài gói công khai. Chấm lại toàn bộ cần các đầu vào đó và đúng checksum trong hồ sơ gốc. [Nguồn và giấy phép DentalVoice](https://huggingface.co/datasets/YiZ0307/DentalVoice).
- Tham chiếu chưa được chuyên gia nha khoa thẩm định độc lập. Chưa đo RTF ASR thuần hoặc tải nhiều cuộc gọi đồng thời. Chênh lệch E2/E3 còn chịu tác động của phân đoạn và lịch cấp transcript.
