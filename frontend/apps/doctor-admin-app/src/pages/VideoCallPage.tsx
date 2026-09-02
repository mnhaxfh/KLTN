// apps/doctor-admin-app/src/pages/VideoCallPage.tsx
import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createVideoApi, createAppointmentApi } from "@app/api-client";
import { useVideoCall } from "../hooks/useVideoCall";
import { useMedicalRecordsByPatient } from "../hooks/useMedicalRecords";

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
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);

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

        {/* ─── CỘT PHẢI: Hồ sơ bệnh án ─── */}
        {showPanel && (
          <div className="lg:w-96 w-full flex-shrink-0 space-y-3">
            <div className="bg-white border rounded-xl shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b bg-gray-50 flex items-center justify-between">
                <h2 className="text-sm font-bold text-gray-800">🗂️ Hồ sơ bệnh án</h2>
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
                    {/* ── Thông tin AI thu thập ── */}
                    {meta && (
                      <div className="space-y-3">
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">🤖 AI thu thập</p>

                        {/* Triệu chứng chính */}
                        {meta.chief_complaint && (
                          <div>
                            <p className="text-xs text-gray-500 mb-0.5">Triệu chứng chính</p>
                            <p className="text-sm font-semibold text-gray-800">{meta.chief_complaint}</p>
                          </div>
                        )}

                        {/* Thời gian & mức độ */}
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

                        {/* Triệu chứng chi tiết */}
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

                        {/* Chuyên khoa đề xuất */}
                        {meta.suggested_specialty && (
                          <div>
                            <p className="text-xs text-gray-500 mb-0.5">Chuyên khoa đề xuất</p>
                            <span className="text-xs bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-1 rounded-lg font-medium">
                              🏥 {meta.suggested_specialty}
                            </span>
                          </div>
                        )}

                        {/* Confidence */}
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

                        {/* Cảnh báo khẩn */}
                        {meta.recommend_emergency && (
                          <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
                            <span className="text-lg">🚨</span>
                            <p className="text-xs text-red-700 font-semibold">AI cảnh báo: bệnh nhân có thể cần cấp cứu. Xác nhận ngay!</p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Divider */}
                    {meta && selectedRecord.ai_diagnosis_text && <hr className="border-dashed" />}

                    {/* ── Nhận định AI ── */}
                    {selectedRecord.ai_diagnosis_text && (
                      <div>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">📋 Nhận định sơ bộ AI</p>
                        <p className="text-sm text-gray-700 bg-blue-50 border border-blue-100 rounded-lg p-3 leading-relaxed">
                          {selectedRecord.ai_diagnosis_text}
                        </p>
                      </div>
                    )}

                    {/* ── Chẩn đoán bác sĩ ── */}
                    {selectedRecord.doctor_diagnosis && (
                      <div>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">👨‍⚕️ Chẩn đoán bác sĩ</p>
                        <p className="text-sm text-gray-800 bg-green-50 border border-green-100 rounded-lg p-3 leading-relaxed">
                          {selectedRecord.doctor_diagnosis}
                        </p>
                      </div>
                    )}

                    {/* ── Đơn thuốc ── */}
                    {selectedRecord.prescription && (
                      <div>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-1">💊 Đơn thuốc</p>
                        <p className="text-sm text-gray-800 bg-yellow-50 border border-yellow-100 rounded-lg p-3 leading-relaxed whitespace-pre-wrap">
                          {selectedRecord.prescription}
                        </p>
                      </div>
                    )}

                    {/* Link xem đầy đủ */}
                    <button
                      onClick={() => navigate(`/medical-records/${selectedRecord.id}`)}
                      className="w-full text-xs text-blue-600 hover:text-blue-800 border border-blue-200 hover:bg-blue-50 rounded-lg py-2 transition-colors font-medium"
                    >
                      📂 Xem hồ sơ đầy đủ →
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
