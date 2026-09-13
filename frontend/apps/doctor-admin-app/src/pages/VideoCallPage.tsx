// apps/doctor-admin-app/src/pages/VideoCallPage.tsx
import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createVideoApi, createAppointmentApi } from "@app/api-client";
import { useVideoCall } from "../hooks/useVideoCall";
import { useMedicalRecordsByPatient } from "../hooks/useMedicalRecords";
import { useTranscript } from "../hooks/useTranscript";

const videoApi = createVideoApi(api);
const appointmentApi = createAppointmentApi(api);

// Hiển thị badge mức độ urgency
function UrgencyBadge({ level }: { level?: string }) {
  if (!level) return null;
  const map: Record<string, { label: string; cls: string }> = {
    urgent: { label: "🔴 Khẩn cấp", cls: "bg-red-100 text-red-700 border-red-200" },
    soon:   { label: "🟡 Sớm",      cls: "bg-yellow-100 text-yellow-700 border-yellow-200" },
    routine:{ label: "🟢 Bình thường",cls: "bg-green-100 text-green-700 border-green-200" },
  };
  const { label, cls } = map[level] ?? { label: level, cls: "bg-gray-100 text-gray-700 border-gray-200" };
  return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${cls}`}>{label}</span>;
}

// Severity badge
function SeverityBadge({ level }: { level?: string }) {
  if (!level) return null;
  const map: Record<string, { label: string; cls: string }> = {
    severe:  { label: "Nặng",    cls: "bg-red-100 text-red-700" },
    moderate:{ label: "Trung bình", cls: "bg-yellow-100 text-yellow-700" },
    mild:    { label: "Nhẹ",     cls: "bg-green-100 text-green-700" },
  };
  const { label, cls } = map[level] ?? { label: level, cls: "bg-gray-100 text-gray-700" };
  return <span className={`text-xs font-medium px-2 py-0.5 rounded ${cls}`}>{label}</span>;
}

export default function VideoCallPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const [showPanel, setShowPanel] = useState(true);
  const [activeTab, setActiveTab] = useState<"record" | "transcript">("record");
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [showTreatmentModal, setShowTreatmentModal] = useState(false);
  const transcriptBottomRef = useRef<HTMLDivElement>(null);

  // State cho phiếu điều trị đang chỉnh sửa — tách khỏi treatmentRecord để bác sĩ edit tự do
  const [editedRecord, setEditedRecord] = useState<Record<string, string>>({});
  const [isSaved, setIsSaved] = useState(false);

  const {
    status,
    errorMessage,
    isMicOn,
    isCamOn,
    permissionStatus,
    requestPermissions,
    toggleMic,
    toggleCam,
    join,
    endCall,
    localVideoRef,
    remoteVideoRef,
  } = useVideoCall(appointmentId!);

  // Transcript STT — chỉ poll khi đang trong call hoặc đã kết thúc (để xem lại)
  const isTranscriptActive = status === "connected" || status === "ended";
  const {
    segments,
    treatmentRecord,
    setTreatmentRecord,
    summarize,
    isSummarizing,
    summarizeError,
  } = useTranscript(appointmentId!, isTranscriptActive);

  // Auto-scroll transcript xuống dòng mới nhất
  useEffect(() => {
    transcriptBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [segments.length]);

  // Khi AI trả về treatmentRecord mới → khởi tạo editedRecord để bác sĩ chỉnh sửa
  useEffect(() => {
    if (!treatmentRecord) return;
    setEditedRecord({
      trieu_chung:    treatmentRecord.trieu_chung    ?? "",
      tien_su:        treatmentRecord.tien_su        ?? "",
      kham_lam_sang:  treatmentRecord.kham_lam_sang  ?? "",
      chan_doan_so_bo: treatmentRecord.chan_doan_so_bo ?? "",
      huong_dieu_tri: treatmentRecord.huong_dieu_tri ?? "",
    });
    setIsSaved(false);
  }, [treatmentRecord]);

  const { data: appointment } = useQuery({
    queryKey: ["appointment", appointmentId],
    queryFn: () => appointmentApi.getById(appointmentId!),
    enabled: Boolean(appointmentId),
  });

  const { data: roomStatus, refetch } = useQuery({
    queryKey: ["video", "room", appointmentId],
    queryFn: () => videoApi.getRoomStatus(appointmentId!),
    refetchInterval: status === "idle" ? 4000 : false,
    enabled: Boolean(appointmentId),
  });

  // Lấy toàn bộ hồ sơ bệnh án của bệnh nhân này
  const { data: medicalRecords, isLoading: isLoadingRecords } = useMedicalRecordsByPatient(
    appointment?.patient_id
  );

  // Auto-select record liên quan đến appointment này (nếu có)
  useEffect(() => {
    if (!medicalRecords || medicalRecords.length === 0) return;
    // Ưu tiên record có chat_session_id khớp với appointment
    const linked = medicalRecords.find(
      (r) => appointment?.chat_session_id && r.chat_session_id === appointment.chat_session_id
    );
    setSelectedRecordId((linked ?? medicalRecords[0]).id as string);
  }, [medicalRecords, appointment]);

  const selectedRecord = medicalRecords?.find((r) => (r.id as string) === selectedRecordId);
  const meta = selectedRecord?.ai_result_metadata as Record<string, any> | undefined;

  useEffect(() => {
    if (status === "ended") refetch();
  }, [status, refetch]);

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="bg-white border rounded-xl p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-gray-900">📹 Phòng tư vấn Video</h1>
            <span className="text-xs bg-blue-100 text-blue-800 font-semibold px-2.5 py-0.5 rounded-full">LiveKit</span>
          </div>
          {appointment && (
            <p className="text-sm text-gray-600 mt-0.5">
              Bệnh nhân: <strong className="text-gray-800">{appointment.patient_id}</strong>
              {appointment.reason && <span className="ml-2 text-gray-500">— {appointment.reason}</span>}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowPanel((v) => !v)}
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium px-3 py-2 rounded-lg transition-colors flex items-center gap-1.5"
          >
            🗂️ {showPanel ? "Ẩn hồ sơ" : "Hiện hồ sơ"}
          </button>
          <button
            onClick={() => navigate("/doctor/dashboard")}
            className="border border-gray-300 hover:bg-gray-100 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
          >
            ← Dashboard
          </button>
        </div>
      </div>

      {/* Main Content — 2 cột khi panel mở */}
      <div className={`flex gap-4 items-start ${showPanel ? "flex-col lg:flex-row" : ""}`}>

        {/* ─── CỘT TRÁI: Video ─── */}
        <div className={showPanel ? "lg:flex-1 w-full" : "w-full"}>
          {/* Video Container */}
          <div className="relative bg-gray-900 rounded-2xl overflow-hidden shadow-2xl aspect-video border border-gray-800 flex items-center justify-center">
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />

            {/* PiP local */}
            <div className="absolute top-3 right-3 w-32 md:w-44 aspect-video bg-gray-800 rounded-xl overflow-hidden border-2 border-white/20 shadow-lg">
              <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
              <span className="absolute bottom-1 left-1.5 text-[10px] bg-black/60 text-white px-1 py-0.5 rounded">Bác sĩ</span>
            </div>

            {/* Idle overlay */}
            {status === "idle" && (
              <div className="absolute inset-0 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center text-white p-6 space-y-4 text-center">
                <div className="w-14 h-14 bg-blue-600/20 border-2 border-blue-500 rounded-full flex items-center justify-center text-3xl animate-pulse">🩺</div>
                <div>
                  <h3 className="text-lg font-semibold">Phòng tư vấn trực tuyến</h3>
                  <p className="text-sm text-gray-300 mt-1">
                    {roomStatus?.call_state === "ongoing"
                      ? "Cuộc gọi đang diễn ra. Bấm để tham gia."
                      : "Bắt đầu cuộc gọi với bệnh nhân."}
                  </p>
                </div>
                {permissionStatus !== "granted" && (
                  <button
                    onClick={requestPermissions}
                    disabled={permissionStatus === "requesting"}
                    className="bg-yellow-500 hover:bg-yellow-600 disabled:opacity-60 text-white font-semibold px-5 py-2.5 rounded-xl shadow-lg transition-transform active:scale-95 flex items-center gap-2"
                  >
                    {permissionStatus === "requesting" ? (
                      <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Đang yêu cầu quyền...</>
                    ) : "🎙️📷 Cho phép Camera & Micro"}
                  </button>
                )}
                {permissionStatus === "granted" && (
                  <button onClick={join} className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-6 py-3 rounded-xl shadow-lg transition-transform active:scale-95">
                    🚀 Bắt đầu cuộc gọi
                  </button>
                )}
                {permissionStatus === "denied" && (
                  <p className="text-sm text-rose-300 max-w-xs">⚠️ Quyền bị từ chối. Vào Cài đặt trình duyệt để cấp quyền.</p>
                )}
              </div>
            )}

            {status === "connecting" && (
              <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center text-white space-y-3">
                <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-sm font-medium">Đang kết nối...</p>
              </div>
            )}

            {status === "ended" && (
              <div className="absolute inset-0 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center text-white p-6 space-y-3 text-center">
                <span className="text-4xl">🏁</span>
                <h3 className="text-xl font-bold">Cuộc gọi đã kết thúc</h3>
                <p className="text-sm text-gray-400">Buổi khám tư vấn đã hoàn tất.</p>
                {appointment?.patient_id && (
                  <button
                    onClick={() => navigate(`/doctor/patients/${appointment.patient_id}`)}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-5 py-2.5 rounded-xl text-sm mt-2 transition-colors shadow"
                  >
                    📝 Viết chẩn đoán & Đơn thuốc
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3 rounded-xl text-sm flex items-center gap-2 mt-3">
              <span>⚠️</span><span>{errorMessage}</span>
            </div>
          )}

          {/* Control Bar */}
          {status === "connected" && (
            <div className="bg-white border rounded-xl p-4 shadow-sm flex items-center justify-center gap-3 mt-3">
              <button
                onClick={toggleMic}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors border ${
                  isMicOn ? "bg-gray-100 text-gray-800 hover:bg-gray-200 border-gray-300" : "bg-rose-100 text-rose-700 border-rose-300"
                }`}
              >
                {isMicOn ? "🎙️ Tắt Mic" : "🔇 Bật Mic"}
              </button>
              <button
                onClick={toggleCam}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors border ${
                  isCamOn ? "bg-gray-100 text-gray-800 hover:bg-gray-200 border-gray-300" : "bg-rose-100 text-rose-700 border-rose-300"
                }`}
              >
                {isCamOn ? "📹 Tắt Cam" : "📷 Bật Cam"}
              </button>
              <button
                onClick={endCall}
                className="bg-rose-600 hover:bg-rose-700 text-white font-semibold px-6 py-2.5 rounded-xl text-sm shadow-md transition-all active:scale-95 flex items-center gap-2"
              >
                🔴 Kết thúc
              </button>
            </div>
          )}
        </div>

        {/* ─── CỘT PHẢI: Hồ sơ bệnh án + Transcript ─── */}
        {showPanel && (
          <div className="lg:w-96 w-full flex-shrink-0 space-y-3">
            <div className="bg-white border rounded-xl shadow-sm overflow-hidden">
              {/* Tab bar */}
              <div className="flex border-b bg-gray-50">
                <button
                  onClick={() => setActiveTab("record")}
                  className={`flex-1 px-4 py-2.5 text-xs font-semibold transition-colors ${
                    activeTab === "record"
                      ? "bg-white text-blue-700 border-b-2 border-blue-600"
                      : "text-gray-500 hover:text-gray-700"
                  }`}
                >
                  🗂️ Hồ sơ bệnh án
                </button>
                <button
                  onClick={() => setActiveTab("transcript")}
                  className={`flex-1 px-4 py-2.5 text-xs font-semibold transition-colors relative ${
                    activeTab === "transcript"
                      ? "bg-white text-blue-700 border-b-2 border-blue-600"
                      : "text-gray-500 hover:text-gray-700"
                  }`}
                >
                  🎙️ Transcript
                  {segments.length > 0 && (
                    <span className="ml-1.5 inline-flex items-center justify-center w-4 h-4 bg-blue-600 text-white text-[9px] font-bold rounded-full">
                      {segments.length > 99 ? "99+" : segments.length}
                    </span>
                  )}
                </button>
              </div>

              {/* ── Tab: Hồ sơ bệnh án ── */}
              {activeTab === "record" && (
                <>
                  <div className="px-4 py-2 border-b bg-gray-50/50 flex items-center justify-between">
                    {isLoadingRecords && <span className="text-xs text-gray-400 animate-pulse">Đang tải...</span>}
                    {medicalRecords && (
                      <span className="text-xs text-gray-500">{medicalRecords.length} hồ sơ</span>
                    )}
                  </div>

                  {/* Danh sách hồ sơ (tab nhỏ) */}
                  {medicalRecords && medicalRecords.length > 0 && (
                    <div className="flex gap-1.5 p-3 overflow-x-auto border-b bg-gray-50/50">
                      {medicalRecords.map((r, i) => (
                        <button
                          key={r.id as string}
                          onClick={() => setSelectedRecordId(r.id as string)}
                          className={`flex-shrink-0 text-xs px-2.5 py-1.5 rounded-lg border transition-colors font-medium ${
                            selectedRecordId === (r.id as string)
                              ? "bg-blue-600 text-white border-blue-600"
                              : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                          }`}
                        >
                          #{i + 1} — {new Date(r.created_at).toLocaleDateString("vi-VN")}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Chi tiết hồ sơ được chọn */}
                  <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
                    {!medicalRecords || medicalRecords.length === 0 ? (
                      <p className="text-sm text-gray-400 text-center py-6">
                        {isLoadingRecords ? "Đang tải hồ sơ..." : "Chưa có hồ sơ bệnh án nào."}
                      </p>
                    ) : !selectedRecord ? null : (
                      <>
                        {meta && (
                          <div className="space-y-3">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">🤖 AI thu thập</p>
                            {meta.chief_complaint && (
                              <div>
                                <p className="text-xs text-gray-500 mb-0.5">Triệu chứng chính</p>
                                <p className="text-sm font-semibold text-gray-800">{meta.chief_complaint}</p>
                              </div>
                            )}
                            <div className="flex flex-wrap gap-2">
                              {meta.duration && (
                                <div className="bg-gray-50 border rounded-lg px-3 py-1.5">
                                  <p className="text-[10px] text-gray-400">Thời gian</p>
                                  <p className="text-xs font-semibold text-gray-700">{meta.duration}</p>
                                </div>
                              )}
                              {meta.severity && (
                                <div className="bg-gray-50 border rounded-lg px-3 py-1.5">
                                  <p className="text-[10px] text-gray-400">Mức độ</p>
                                  <SeverityBadge level={meta.severity} />
                                </div>
                              )}
                              {meta.urgency_level && (
                                <div className="bg-gray-50 border rounded-lg px-3 py-1.5">
                                  <p className="text-[10px] text-gray-400">Urgency</p>
                                  <UrgencyBadge level={meta.urgency_level} />
                                </div>
                              )}
                            </div>
                            {meta.symptoms && meta.symptoms.length > 0 && (
                              <div>
                                <p className="text-xs text-gray-500 mb-1">Triệu chứng đi kèm</p>
                                <div className="flex flex-wrap gap-1.5">
                                  {(meta.symptoms as string[]).map((s, i) => (
                                    <span key={i} className="text-xs bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full">
                                      {s}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                            {meta.suggested_specialty && (
                              <div>
                                <p className="text-xs text-gray-500 mb-0.5">Chuyên khoa đề xuất</p>
                                <span className="text-xs bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-1 rounded-lg font-medium">
                                  🏥 {meta.suggested_specialty}
                                </span>
                              </div>
                            )}
                            {meta.confidence != null && (
                              <div>
                                <div className="flex justify-between text-xs text-gray-500 mb-1">
                                  <span>Độ tin cậy AI</span>
                                  <span className="font-medium">{Math.round(meta.confidence * 100)}%</span>
                                </div>
                                <div className="w-full bg-gray-200 rounded-full h-1.5">
                                  <div
                                    className="bg-blue-500 h-1.5 rounded-full transition-all"
                                    style={{ width: `${Math.round(meta.confidence * 100)}%` }}
                                  />
                                </div>
                              </div>
                            )}
                            {meta.recommend_emergency && (
                              <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
                                <span className="text-lg">🚨</span>
                                <p className="text-xs text-red-700 font-semibold">AI cảnh báo: bệnh nhân có thể cần cấp cứu. Xác nhận ngay!</p>
                              </div>
                            )}
                          </div>
                        )}
                        {meta && selectedRecord.ai_diagnosis_text && <hr className="border-dashed" />}
                        {selectedRecord.ai_diagnosis_text && (
                          <div>
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">📋 Nhận định sơ bộ AI</p>
                            <p className="text-sm text-gray-700 bg-blue-50 border border-blue-100 rounded-lg p-3 leading-relaxed">
                              {selectedRecord.ai_diagnosis_text}
                            </p>
                          </div>
                        )}
                        {selectedRecord.doctor_diagnosis && (
                          <div>
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">👨‍⚕️ Chẩn đoán bác sĩ</p>
                            <p className="text-sm text-gray-800 bg-green-50 border border-green-100 rounded-lg p-3 leading-relaxed">
                              {selectedRecord.doctor_diagnosis}
                            </p>
                          </div>
                        )}
                        {selectedRecord.prescription && (
                          <div>
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">💊 Đơn thuốc</p>
                            <p className="text-sm text-gray-800 bg-yellow-50 border border-yellow-100 rounded-lg p-3 leading-relaxed whitespace-pre-wrap">
                              {selectedRecord.prescription}
                            </p>
                          </div>
                        )}
                        <button
                          onClick={() => navigate(`/medical-records/${selectedRecord.id}`)}
                          className="w-full text-xs text-blue-600 hover:text-blue-800 border border-blue-200 hover:bg-blue-50 rounded-lg py-2 transition-colors font-medium"
                        >
                          📂 Xem hồ sơ đầy đủ →
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}

              {/* ── Tab: Transcript ── */}
              {activeTab === "transcript" && (
                <div className="flex flex-col" style={{ height: "60vh" }}>
                  {/* Danh sách segment */}
                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {segments.length === 0 ? (
                      <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-2">
                        <span className="text-3xl">🎙️</span>
                        <p className="text-xs text-center">
                          {isTranscriptActive
                            ? "Đang chờ giọng nói... (agent worker đang lắng nghe)"
                            : "Tham gia cuộc gọi để xem transcript."}
                        </p>
                      </div>
                    ) : (
                      <>
                        {segments.map((seg) => (
                          <div
                            key={seg.id}
                            className={`flex gap-2 ${seg.speaker === "doctor" ? "flex-row-reverse" : "flex-row"}`}
                          >
                            {/* Avatar */}
                            <div
                              className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white ${
                                seg.speaker === "doctor" ? "bg-blue-600" : "bg-emerald-600"
                              }`}
                            >
                              {seg.speaker === "doctor" ? "BS" : "BN"}
                            </div>
                            {/* Bubble */}
                            <div
                              className={`max-w-[80%] px-3 py-2 rounded-2xl text-xs leading-relaxed ${
                                seg.speaker === "doctor"
                                  ? "bg-blue-600 text-white rounded-tr-sm"
                                  : "bg-gray-100 text-gray-800 rounded-tl-sm"
                              }`}
                            >
                              {seg.text}
                            </div>
                          </div>
                        ))}
                        <div ref={transcriptBottomRef} />
                      </>
                    )}
                  </div>

                  {/* Nút tóm tắt */}
                  <div className="border-t p-3">
                    {summarizeError && (
                      <p className="text-xs text-rose-600 mb-2">
                        ⚠️ {(summarizeError as Error).message ?? "Lỗi khi tóm tắt"}
                      </p>
                    )}
                    <button
                      onClick={() => {
                        summarize();
                        setShowTreatmentModal(true);
                      }}
                      disabled={isSummarizing || segments.length === 0}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold px-4 py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2"
                    >
                      {isSummarizing ? (
                        <>
                          <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Đang tóm tắt...
                        </>
                      ) : (
                        "✨ Tóm tắt → Phiếu điều trị"
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Modal phiếu điều trị ── */}
      {showTreatmentModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
            {/* Header */}
            <div className="px-6 py-4 border-b flex items-center justify-between flex-shrink-0">
              <div>
                <h2 className="text-base font-bold text-gray-900">📋 Phiếu điều trị</h2>
                <p className="text-xs text-gray-400 mt-0.5">AI tóm tắt — bác sĩ có thể chỉnh sửa trước khi lưu</p>
              </div>
              <button
                onClick={() => setShowTreatmentModal(false)}
                className="text-gray-400 hover:text-gray-600 text-xl font-light"
              >
                ✕
              </button>
            </div>

            {/* Body — scrollable */}
            <div className="overflow-y-auto flex-1 p-6 space-y-4">
              {isSummarizing && !treatmentRecord ? (
                <div className="flex flex-col items-center gap-3 py-8">
                  <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm text-gray-500">AI đang đọc transcript và trích xuất...</p>
                </div>
              ) : treatmentRecord ? (
                <>
                  {[
                    { key: "trieu_chung",    label: "🤒 Triệu chứng",      rows: 3 },
                    { key: "tien_su",        label: "📖 Tiền sử bệnh",      rows: 2 },
                    { key: "kham_lam_sang",  label: "🔬 Khám lâm sàng",     rows: 3 },
                    { key: "chan_doan_so_bo", label: "🩺 Chẩn đoán sơ bộ",  rows: 2 },
                    { key: "huong_dieu_tri", label: "💊 Hướng điều trị",    rows: 4 },
                  ].map(({ key, label, rows }) => (
                    <div key={key}>
                      <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">
                        {label}
                      </label>
                      <textarea
                        rows={rows}
                        value={editedRecord[key] ?? ""}
                        onChange={(e) => {
                          setEditedRecord((prev) => ({ ...prev, [key]: e.target.value }));
                          setIsSaved(false);
                        }}
                        placeholder="Không có thông tin — bác sĩ có thể nhập tay"
                        className="w-full text-sm text-gray-800 border border-gray-200 rounded-lg px-3 py-2.5 leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-shadow placeholder:text-gray-300"
                      />
                    </div>
                  ))}

                  {treatmentRecord.raw_transcript && (
                    <details>
                      <summary className="text-xs text-gray-400 cursor-pointer hover:text-gray-600 select-none">
                        📝 Xem transcript gốc
                      </summary>
                      <pre className="mt-2 text-[11px] text-gray-600 bg-gray-50 border rounded-lg p-3 overflow-x-auto whitespace-pre-wrap leading-relaxed max-h-40">
                        {treatmentRecord.raw_transcript}
                      </pre>
                    </details>
                  )}
                </>
              ) : (
                <p className="text-sm text-gray-500 text-center py-6">Chưa có dữ liệu tóm tắt.</p>
              )}
            </div>

            {/* Footer — fixed ở đáy modal */}
            {treatmentRecord && (
              <div className="px-6 py-4 border-t flex-shrink-0 space-y-2">
                {isSaved && (
                  <p className="text-xs text-emerald-600 text-center font-medium">✅ Đã lưu thay đổi</p>
                )}
                <div className="flex gap-2">
                  {/* Lưu nháp ngay trong modal — chỉ cập nhật editedRecord local */}
                  <button
                    onClick={() => setIsSaved(true)}
                    disabled={!treatmentRecord}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5"
                  >
                    💾 Lưu chỉnh sửa
                  </button>
                  <button
                    onClick={() => {
                      // Điều hướng sang trang hồ sơ bệnh nhân kèm data đã chỉnh sửa qua state
                      navigate(`/doctor/patients/${appointment?.patient_id}`, {
                        state: {
                          prefill: {
                            doctor_diagnosis: [
                              editedRecord.chan_doan_so_bo,
                              editedRecord.kham_lam_sang,
                            ]
                              .filter(Boolean)
                              .join("\n\n"),
                            prescription: editedRecord.huong_dieu_tri ?? "",
                            note: [
                              editedRecord.trieu_chung && `Triệu chứng: ${editedRecord.trieu_chung}`,
                              editedRecord.tien_su     && `Tiền sử: ${editedRecord.tien_su}`,
                            ]
                              .filter(Boolean)
                              .join("\n"),
                          },
                        },
                      });
                      setShowTreatmentModal(false);
                    }}
                    disabled={!appointment?.patient_id}
                    className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
                  >
                    📝 Lưu vào hồ sơ bệnh án
                  </button>
                  <button
                    onClick={() => setShowTreatmentModal(false)}
                    className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium px-3 py-2.5 rounded-xl transition-colors"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
