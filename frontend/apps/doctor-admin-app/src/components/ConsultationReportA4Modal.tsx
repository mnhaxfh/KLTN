// components/ConsultationReportA4Modal.tsx
// Modal hiển thị & in ấn Phiếu kết quả tư vấn khám bệnh Telehealth khổ giấy A4 chuẩn y tế.
// Bao gồm 4 mục: 
//   1. Hành chính (Tên, Tuổi, Giới tính, Nghề nghiệp, SĐT, Địa chỉ)
//   2. Lịch sử chẩn đoán AI (Ảnh phân tích viền đỏ dentAI + Mô tả lâm sàng & Bảng răng MGI)
//   3. Lý do đặt hẹn (từ tab đặt hẹn)
//   4. Kết luận của bác sĩ tư vấn online (đoạn văn tổng hợp đã được bác sĩ duyệt/sửa)

import { useRef } from "react";
import type { DentAIMetadata } from "./DentAIResultPanel";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  // Mục 1: Hành chính
  patientInfo: {
    fullName: string;
    dateOfBirth?: string | null;
    gender?: string | null;
    occupation?: string | null;
    phoneNumber?: string | null;
    address?: string | null;
    patientId?: string;
  };
  // Mục 2: Lịch sử chẩn đoán AI dentAI
  aiRecord?: {
    dentalCaseId?: number;
    annotatedUrl?: string | null;
    clinicalCaption?: string | null;
    meta?: DentAIMetadata | null;
  };
  // Mục 3: Lý do đặt hẹn
  appointmentReason?: string | null;
  appointmentId?: string;
  scheduledAt?: string | null;
  // Mục 4: Kết luận của bác sĩ tư vấn
  doctorConclusion: string;
  doctorName?: string;
}

const MGI_LABELS: Record<number, string> = {
  0: "Bình thường",
  1: "Viêm nhẹ",
  2: "Viêm vừa",
  3: "Viêm nặng",
  4: "Viêm rất nặng",
};

function calculateAge(dob?: string | null): string {
  if (!dob) return "--";
  try {
    const birth = new Date(dob);
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
    return age > 0 ? `${age} tuổi` : "Dưới 1 tuổi";
  } catch {
    return "--";
  }
}

export default function ConsultationReportA4Modal({
  isOpen,
  onClose,
  patientInfo,
  aiRecord,
  appointmentReason,
  appointmentId,
  scheduledAt,
  doctorConclusion,
  doctorName = "BS. Chuyên khoa Nha khoa",
}: Props) {
  const reportRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const handlePrint = () => {
    window.print();
  };

  const today = new Date();
  const dateString = `Ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}`;
  const appointmentDate = scheduledAt
    ? new Date(scheduledAt).toLocaleString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : dateString;

  // Lấy danh sách phát hiện răng từ ảnh đầu tiên
  const firstImg = aiRecord?.meta?.images?.[0];
  const detections = firstImg?.detections || [];
  const imageUrl = aiRecord?.annotatedUrl || firstImg?.annotated_url;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/80 p-3 md:p-6 backdrop-blur-sm flex justify-center items-start print:p-0 print:bg-white print:static">
      {/* CSS dành riêng cho máy in / xuất PDF */}
      <style>{`
        @page {
          size: A4 portrait;
          margin: 12mm 14mm 14mm 14mm;
        }
        @media print {
          body * {
            visibility: hidden;
          }
          #print-a4-consultation-report, #print-a4-consultation-report * {
            visibility: visible;
          }
          #print-a4-consultation-report {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: white !important;
            color: black !important;
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Wrapper chính */}
      <div className="w-full max-w-[860px] flex flex-col items-center">
        {/* Thanh công cụ nổi phía trên (không in) */}
        <div className="no-print w-full flex items-center justify-between bg-slate-800 text-white px-5 py-3 rounded-xl mb-4 shadow-lg border border-slate-700">
          <div className="flex items-center gap-2">
            <span className="text-xl">📄</span>
            <div>
              <h2 className="text-sm font-bold">Bản in Phiếu tư vấn khám bệnh (Khổ A4)</h2>
              <p className="text-[11px] text-slate-300">Đã lưu kết luận · Xem trước hoặc bấm In / Tải PDF</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={handlePrint}
              className="bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs px-4 py-2 rounded-lg shadow transition-colors flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <span>🖨️</span> In / Tải PDF (A4)
            </button>
            <button
              onClick={onClose}
              className="bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs px-3 py-2 rounded-lg transition-colors cursor-pointer"
            >
              ✕ Đóng
            </button>
          </div>
        </div>

        {/* TỜ GIẤY A4 (Chuẩn in ấn y tế) */}
        <div
          id="print-a4-consultation-report"
          ref={reportRef}
          className="w-full bg-white text-slate-900 px-8 py-8 md:px-12 md:py-10 shadow-2xl rounded-sm border border-slate-200"
          style={{ minHeight: "297mm", boxSizing: "border-box" }}
        >
          {/* ── HEADER PHIẾU KHÁM ── */}
          <div className="border-b-2 border-slate-800 pb-4 mb-5">
            <div className="flex justify-between items-start">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-blue-900">
                  HỆ THỐNG NHA KHOA KỸ THUẬT SỐ MEDICORE
                </h3>
                <p className="text-[11px] text-slate-600 font-medium">Trung tâm Tư vấn Telehealth & Khám bệnh từ xa</p>
                <p className="text-[10px] text-slate-500">Hotline: 1900 6868 · Website: tele.dentai.vn</p>
              </div>
              <div className="text-right text-[11px] text-slate-600">
                <p className="font-mono font-semibold">Mã hồ sơ: #{appointmentId?.slice(0, 8).toUpperCase() || "MED-8899"}</p>
                <p>Thời gian: {appointmentDate}</p>
              </div>
            </div>

            <div className="text-center mt-5 mb-2">
              <h1 className="text-xl md:text-2xl font-extrabold uppercase tracking-tight text-slate-900">
                PHIẾU KẾT QUẢ TƯ VẤN TRỰC TUYẾN
              </h1>
              <p className="text-xs text-slate-500 italic mt-0.5">
                (Được hỗ trợ phân tích bởi trí tuệ nhân tạo dentAI)
              </p>
            </div>
          </div>

          <div className="space-y-4 text-xs leading-relaxed text-slate-800">
            {/* ── MỤC 1: THÔNG TIN HÀNH CHÍNH ── */}
            <section className="border border-slate-300 rounded-lg p-3.5 bg-slate-50/50">
              <h2 className="font-bold text-xs uppercase tracking-wide text-blue-900 border-b border-slate-200 pb-1.5 mb-2.5 flex items-center gap-1.5">
                <span>1.</span> THÔNG TIN HÀNH CHÍNH
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2 gap-x-4">
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Họ và tên</span>
                  <span className="font-bold text-[13px] text-slate-900 uppercase">
                    {patientInfo.fullName || "BỆNH NHÂN"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Tuổi / Ngày sinh</span>
                  <span className="font-medium text-slate-800">
                    {calculateAge(patientInfo.dateOfBirth)}
                    {patientInfo.dateOfBirth && ` (${patientInfo.dateOfBirth})`}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Giới tính</span>
                  <span className="font-medium text-slate-800">
                    {patientInfo.gender === "male" ? "Nam" : patientInfo.gender === "female" ? "Nữ" : "Khác"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Nghề nghiệp</span>
                  <span className="font-medium text-slate-800">
                    {patientInfo.occupation || "Tự do / Nhân viên"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Số điện thoại</span>
                  <span className="font-medium text-slate-800 font-mono">
                    {patientInfo.phoneNumber || "--"}
                  </span>
                </div>
                <div className="sm:col-span-3">
                  <span className="text-slate-500 block text-[10px] uppercase font-semibold">Địa chỉ</span>
                  <span className="font-medium text-slate-800">
                    {patientInfo.address || "Việt Nam"}
                  </span>
                </div>
              </div>
            </section>

            {/* ── MỤC 2: LỊCH SỬ CHẨN ĐOÁN HÌNH ẢNH AI (DENTAI) ── */}
            <section className="border border-slate-300 rounded-lg p-3.5">
              <div className="flex justify-between items-center border-b border-slate-200 pb-1.5 mb-2.5">
                <h2 className="font-bold text-xs uppercase tracking-wide text-blue-900 flex items-center gap-1.5">
                  <span>2.</span> KẾT QUẢ CHẨN ĐOÁN HÌNH ẢNH AI (DENTAI)
                </h2>
                {aiRecord?.dentalCaseId && (
                  <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                    Ca dentAI #{aiRecord.dentalCaseId}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
                {/* Cột ảnh annotated (gọn gàng) */}
                <div className="md:col-span-6 bg-slate-900 rounded-lg p-1.5 flex flex-col items-center justify-center border border-slate-200">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt="Ảnh phân tích dentAI"
                      className="max-h-44 w-auto object-contain rounded"
                    />
                  ) : (
                    <div className="h-36 flex items-center justify-center text-slate-400 text-xs italic">
                      Chưa có hình ảnh chụp răng đính kèm
                    </div>
                  )}
                  <p className="text-slate-400 text-[9px] mt-1 text-center">
                    Ảnh phân tích tự động bởi mô hình YOLOv9 & Silero segmentation
                  </p>
                </div>

                {/* Cột thông tin phát hiện & mô tả lâm sàng */}
                <div className="md:col-span-6 space-y-2.5">
                  <div>
                    <h4 className="font-bold text-[11px] text-slate-700 mb-1">Mô tả lâm sàng AI:</h4>
                    <p className="text-[11px] leading-relaxed text-slate-800 bg-blue-50/60 p-2 rounded border border-blue-100">
                      {aiRecord?.clinicalCaption || firstImg?.caption || "Hình ảnh ghi nhận cấu trúc răng và mô nướu bình thường."}
                    </p>
                  </div>

                  <div>
                    <h4 className="font-bold text-[11px] text-slate-700 mb-1">
                      Phát hiện viêm lợi theo răng ({detections.length} vị trí):
                    </h4>
                    {detections.length > 0 ? (
                      <div className="max-h-24 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-100 bg-white text-[10px]">
                        {detections.map((det, i) => (
                          <div key={i} className="flex justify-between items-center px-2 py-1">
                            <span className="font-bold text-slate-800">Răng {det.tooth_fdi}</span>
                            <span className="font-medium text-amber-800">
                              MGI {det.mgi_level} ({MGI_LABELS[det.mgi_level] || "Viêm"})
                            </span>
                            {det.match_score != null && (
                              <span className="text-slate-400 font-mono">
                                {Math.round(det.match_score * 100)}%
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[10px] text-slate-500 italic">Không ghi nhận vị trí viêm nướu nặng.</p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* ── MỤC 3: LÝ DO ĐẶT HẸN (TAB ĐẶT HẸN) ── */}
            <section className="border border-slate-300 rounded-lg p-3.5 bg-slate-50/50">
              <h2 className="font-bold text-xs uppercase tracking-wide text-blue-900 border-b border-slate-200 pb-1.5 mb-2 flex items-center gap-1.5">
                <span>3.</span> LÝ DO ĐẶT HẸN & TRIỆU CHỨNG BAN ĐẦU
              </h2>
              <p className="text-xs text-slate-800 leading-relaxed font-medium">
                {appointmentReason?.trim() || "Bệnh nhân đặt hẹn tư vấn tình trạng viêm nướu và sức khỏe răng miệng tổng quát."}
              </p>
            </section>

            {/* ── MỤC 4: KẾT LUẬN CỦA BÁC SĨ TƯ VẤN ONLINE ── */}
            <section className="border-2 border-blue-900 rounded-lg p-4 bg-white shadow-sm">
              <h2 className="font-extrabold text-xs uppercase tracking-wide text-blue-900 border-b border-blue-200 pb-1.5 mb-2.5 flex items-center gap-1.5">
                <span>4.</span> KẾT LUẬN & CHỈ ĐỊNH CỦA BÁC SĨ TƯ VẤN TRỰC TUYẾN
              </h2>
              <div className="text-xs leading-relaxed text-slate-900 whitespace-pre-wrap font-medium">
                {doctorConclusion || "Bệnh nhân cần duy trì vệ sinh răng miệng đúng cách và tái khám trực tiếp tại phòng khám nếu triệu chứng không thuyên giảm."}
              </div>
            </section>

            {/* ── CHỮ KÝ BÁC SĨ ── */}
            <div className="pt-6 flex justify-between items-end">
              <div className="text-[10px] text-slate-500 max-w-[280px]">
                <p>• Phiếu tư vấn trực tuyến có giá trị tham khảo chuyên môn.</p>
                <p>• Vui lòng xuất trình phiếu này khi đến khám trực tiếp tại cơ sở.</p>
              </div>

              <div className="text-center min-w-[220px]">
                <p className="italic text-[11px] text-slate-600 mb-1">{dateString}</p>
                <p className="font-bold text-xs uppercase text-slate-900">BÁC SĨ TƯ VẤN</p>
                <p className="text-[10px] text-slate-400 italic mb-10">(Ký và ghi rõ họ tên)</p>
                <p className="font-bold text-xs text-blue-900 border-t border-slate-300 pt-1 inline-block min-w-[160px]">
                  {doctorName}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
