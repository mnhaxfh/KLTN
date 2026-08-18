// apps/doctor-admin-app/src/pages/VideoCallPage.tsx
import { useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { createVideoApi, createAppointmentApi } from "@app/api-client";
import { useVideoCall } from "../hooks/useVideoCall";

const videoApi = createVideoApi(api);
const appointmentApi = createAppointmentApi(api);

export default function VideoCallPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();

  const {
    status,
    errorMessage,
    isMicOn,
    isCamOn,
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

  useEffect(() => {
    if (status === "ended") refetch();
  }, [status, refetch]);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header Bar */}
      <div className="bg-white border rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-gray-900">📹 Phòng tư vấn Video Bác sĩ</h1>
            <span className="text-xs bg-blue-100 text-blue-800 font-semibold px-2.5 py-0.5 rounded-full">
              LiveKit Telehealth
            </span>
          </div>
          {appointment && (
            <p className="text-sm text-gray-600 mt-1">
              Bệnh nhân ID: <strong className="text-gray-800">{appointment.patient_id}</strong> | 
              Lý do khám: {appointment.reason || "Khám bệnh"}
            </p>
          )}
        </div>

        <button
          onClick={() => navigate("/doctor/dashboard")}
          className="border border-gray-300 hover:bg-gray-100 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg transition-colors self-start md:self-auto"
        >
          ← Trở về Dashboard
        </button>
      </div>

      {/* Video Container */}
      <div className="relative bg-gray-900 rounded-2xl overflow-hidden shadow-2xl aspect-video border border-gray-800 flex items-center justify-center">
        {/* Remote Video (Full Screen) */}
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="w-full h-full object-cover"
        />

        {/* Local Video (Floating PiP top right) */}
        <div className="absolute top-4 right-4 w-36 md:w-48 aspect-video bg-gray-800 rounded-xl overflow-hidden border-2 border-white/20 shadow-lg">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          <span className="absolute bottom-1 left-2 text-[10px] bg-black/60 text-white px-1.5 py-0.5 rounded">
            Bác sĩ (Camera bản thân)
          </span>
        </div>

        {/* Status Overlay when not connected */}
        {status === "idle" && (
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center text-white p-6 space-y-4 text-center">
            <div className="w-16 h-16 bg-blue-600/20 border-2 border-blue-500 rounded-full flex items-center justify-center text-3xl animate-pulse">
              🩺
            </div>
            <div>
              <h3 className="text-lg font-semibold">Phòng tư vấn khám bệnh trực tuyến</h3>
              <p className="text-sm text-gray-300 mt-1">
                {roomStatus?.call_state === "ongoing"
                  ? "Cuộc gọi đang diễn ra. Bấm nút bên dưới để tham gia."
                  : "Bắt đầu cuộc gọi video tư vấn cho bệnh nhân."}
              </p>
            </div>
            <button
              onClick={join}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-6 py-3 rounded-xl shadow-lg transition-transform active:scale-95"
            >
              🚀 Bắt đầu cuộc gọi Bác sĩ
            </button>
          </div>
        )}

        {status === "connecting" && (
          <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center text-white space-y-3">
            <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-sm font-medium">Đang kết nối tới phòng gọi LiveKit...</p>
          </div>
        )}

        {status === "ended" && (
          <div className="absolute inset-0 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center text-white p-6 space-y-3 text-center">
            <span className="text-4xl">🏁</span>
            <h3 className="text-xl font-bold">Cuộc gọi đã hoàn tất</h3>
            <p className="text-sm text-gray-400">Bạn đã kết thúc buổi khám tư vấn với bệnh nhân.</p>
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
        <div className="bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-xl text-sm flex items-center gap-2">
          <span>⚠️</span>
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Bottom Control Bar */}
      {status === "connected" && (
        <div className="bg-white border rounded-xl p-4 shadow-sm flex items-center justify-center gap-4">
          <button
            onClick={toggleMic}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors border ${
              isMicOn
                ? "bg-gray-100 text-gray-800 hover:bg-gray-200 border-gray-300"
                : "bg-rose-100 text-rose-700 border-rose-300 font-semibold"
            }`}
          >
            {isMicOn ? "🎙️ Tắt Mic" : "🔇 Bật Mic"}
          </button>

          <button
            onClick={toggleCam}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors border ${
              isCamOn
                ? "bg-gray-100 text-gray-800 hover:bg-gray-200 border-gray-300"
                : "bg-rose-100 text-rose-700 border-rose-300 font-semibold"
            }`}
          >
            {isCamOn ? "📹 Tắt Cam" : "📷 Bật Cam"}
          </button>

          <button
            onClick={endCall}
            className="bg-rose-600 hover:bg-rose-700 text-white font-semibold px-6 py-2.5 rounded-xl text-sm shadow-md transition-all active:scale-95 flex items-center gap-2"
          >
            🔴 Kết thúc cuộc gọi
          </button>
        </div>
      )}
    </div>
  );
}