import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  BadgeCheck,
  Camera,
  CameraOff,
  Captions,
  CheckCircle2,
  ChevronRight,
  CircleCheck,
  ClipboardPlus,
  FileText,
  ImagePlus,
  Loader2,
  LockKeyhole,
  Mic,
  MicOff,
  MessagesSquare,
  PanelRight,
  PhoneOff,
  Printer,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
  Video,
  Wifi,
  X,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { api } from "../api";
import { createVideoApi, createAppointmentApi, createDoctorApi } from "@app/api-client";
import { useVideoCall } from "../hooks/useVideoCall";
import ConsultationReportA4Modal from "../components/ConsultationReportA4Modal";
import { useMedicalRecordsByPatient } from "../hooks/useMedicalRecords";
import { useTranscript } from "../hooks/useTranscript";
import DentAIResultPanel from "../components/DentAIResultPanel";
import type { DentAIMetadata } from "../components/DentAIResultPanel";

const videoApi = createVideoApi(api);
const appointmentApi = createAppointmentApi(api);
const doctorApi = createDoctorApi(api);

const commandButton =
  "focus-visible:ring-2 focus-visible:ring-command-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-command-page";

function UrgencyBadge({ level }: { level?: string }) {
  if (!level) return null;
  const map: Record<string, { label: string; cls: string }> = {
    urgent: { label: "Khẩn cấp", cls: "border-rose-200 bg-rose-50 text-rose-700" },
    soon: { label: "Sớm", cls: "border-amber-200 bg-amber-50 text-amber-700" },
    routine: { label: "Bình thường", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  };
  const { label, cls } = map[level] ?? {
    label: level,
    cls: "border-slate-200 bg-slate-50 text-slate-700",
  };
  return <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${cls}`}>{label}</span>;
}

function SeverityBadge({ level }: { level?: string }) {
  if (!level) return null;
  const map: Record<string, { label: string; cls: string }> = {
    severe: { label: "Nặng", cls: "bg-rose-100 text-rose-700" },
    moderate: { label: "Trung bình", cls: "bg-amber-100 text-amber-800" },
    mild: { label: "Nhẹ", cls: "bg-emerald-100 text-emerald-700" },
  };
  const { label, cls } = map[level] ?? { label: level, cls: "bg-slate-100 text-slate-700" };
  return <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${cls}`}>{label}</span>;
}

function WorkspaceHeader({
  appointment,
  status,
  navigate,
  showPanel,
  onTogglePanel,
  onOpenA4,
}: {
  appointment?: { patient_id: string; reason?: string | null };
  status: string;
  navigate: ReturnType<typeof useNavigate>;
  showPanel: boolean;
  onTogglePanel: () => void;
  onOpenA4?: () => void;
}) {
  const statusLabel = status === "connected" ? "Đang ghi" : status === "ended" ? "Đã kết thúc" : "Chờ kết nối";
  const isLive = status === "connected";

  return (
    <header className="border-b border-slate-200 bg-white px-5 py-4 shadow-[0_1px_0_rgba(15,23,42,0.06)] md:px-7">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-4 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-command-brand text-white shadow-[0_8px_18px_rgba(11,99,206,0.26)]">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[18px] font-extrabold tracking-[-0.04em] text-[#0c2d57]">
                MediCore <span className="text-command-brand">AI</span>
              </span>
              <span className="rounded-md border border-blue-100 bg-blue-50 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.13em] text-blue-700">
                Nha khoa
              </span>
            </div>
            <p className="mt-0.5 text-[10px] font-medium tracking-wide text-slate-500">
              Dental Clinical Telehealth · Doctor workspace
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-between gap-3 xl:justify-center">
          <div className="flex min-w-0 flex-1 divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/80 xl:max-w-[590px]">
            <div className="min-w-0 flex-1 px-3 py-2.5 md:px-5">
              <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Bệnh nhân</p>
              <p className="mt-0.5 truncate text-[13px] font-bold text-slate-800">
                {appointment?.patient_id ?? "Đang tải hồ sơ"}
              </p>
            </div>
            <div className="hidden min-w-[132px] px-5 py-2.5 md:block">
              <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Mã cuộc hẹn</p>
              <p className="mt-0.5 truncate font-mono text-[13px] font-semibold text-slate-700">
                #{appointment?.patient_id?.slice(0, 8) ?? "VC-12A45"}
              </p>
            </div>
            <div className="hidden min-w-[155px] px-5 py-2.5 lg:block">
              <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Lý do khám</p>
              <p className="mt-0.5 truncate text-[13px] font-semibold text-slate-700">
                {appointment?.reason || "Tư vấn nha khoa"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 md:px-4 md:py-2.5">
            <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
              {isLive && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
              <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${isLive ? "bg-emerald-500" : "bg-slate-400"}`} />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.08em]">Cuộc gọi trực tuyến</p>
              <p className="font-mono text-[12px] font-bold">12:45 · {statusLabel}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 xl:min-w-[270px] xl:justify-end">
          <div className="flex items-center gap-2 border-l border-slate-200 pl-0 xl:pl-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-blue-100 text-xs font-bold text-command-brand shadow">
              BS
            </div>
            <div>
              <p className="text-[12px] font-bold text-slate-800">Bác sĩ đang khám</p>
              <p className="text-[10px] text-slate-500">Răng Hàm Mặt</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenA4 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenA4}
                className={`border-blue-300 text-blue-700 bg-blue-50/60 hover:bg-blue-100 hover:text-blue-800 font-semibold shadow-xs ${commandButton}`}
                aria-label="Xem phiếu tư vấn khám bệnh A4"
                title="Xem phiếu tư vấn khám bệnh A4"
              >
                <Printer className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <span className="hidden sm:inline">Phiếu A4</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onTogglePanel}
              className={`border-slate-300 text-slate-700 hover:bg-slate-50 ${commandButton}`}
              aria-label={showPanel ? "Ẩn hồ sơ lâm sàng" : "Hiện hồ sơ lâm sàng"}
            >
              <PanelRight className="h-4 w-4" aria-hidden="true" />
              <span className="hidden 2xl:inline">{showPanel ? "Ẩn hồ sơ" : "Hiện hồ sơ"}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => navigate("/doctor/dashboard")}
              className={`text-slate-500 hover:bg-slate-100 hover:text-slate-900 ${commandButton}`}
              aria-label="Quay về dashboard"
              title="Quay về dashboard"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </header>
  );
}

function VideoStage({
  status,
  roomStatus,
  permissionStatus,
  requestPermissions,
  join,
  localVideoRef,
  remoteVideoRef,
  appointment,
}: {
  status: string;
  roomStatus?: { call_state?: string };
  permissionStatus: string;
  requestPermissions: () => void;
  join: () => void;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>;
  appointment?: { patient_id: string };
}) {
  return (
    <div className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-slate-600 bg-slate-950 shadow-[0_22px_50px_rgba(0,0,0,0.28)] aspect-video">
      <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-cover" aria-label="Video bệnh nhân" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-slate-950/10" />
      <div className="pointer-events-none absolute left-4 top-4 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-slate-950/80 px-3 py-2 text-[11px] font-semibold text-white backdrop-blur">
        <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_0_4px_rgba(52,211,153,0.15)]" />
        Webcam bệnh nhân{appointment?.patient_id ? ` · ${appointment.patient_id}` : ""}
      </div>
      <div className="pointer-events-none absolute right-4 top-4 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-slate-950/80 px-3 py-2 font-mono text-[10px] font-semibold text-cyan-200 backdrop-blur">
        <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
        LiveKit HD 1080p <span className="text-slate-500">|</span> 12:45
      </div>

      <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2 rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 text-[11px] font-medium text-white backdrop-blur">
        <AudioLines className="h-4 w-4 text-command-mint" aria-hidden="true" />
        <span className="text-emerald-200">Âm thanh rõ nét</span>
      </div>

      <div className="absolute right-4 top-16 z-10 w-36 overflow-hidden rounded-xl border-2 border-white/40 bg-slate-900 shadow-2xl sm:w-44">
        <div className="relative aspect-[4/3]">
          <video ref={localVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" aria-label="Video bác sĩ" />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-slate-950/75 px-2 py-2 text-[10px] text-white">
            <span>Bác sĩ</span>
            <span className="rounded bg-command-brand px-1.5 py-0.5 font-bold">Bạn</span>
          </div>
          <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full border border-white bg-emerald-400" />
        </div>
      </div>

      {status === "idle" && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center space-y-4 bg-slate-950/85 p-6 text-center text-white backdrop-blur-sm">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-300/40 bg-command-brand/20 text-command-cyan">
            <Video className="h-7 w-7" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Phòng tư vấn trực tuyến</h2>
            <p className="mt-1 text-sm text-slate-300">
              {roomStatus?.call_state === "ongoing" ? "Cuộc gọi đang diễn ra. Bấm để tham gia." : "Bắt đầu cuộc gọi với bệnh nhân."}
            </p>
          </div>
          {permissionStatus !== "granted" && (
            <Button
              type="button"
              onClick={requestPermissions}
              disabled={permissionStatus === "requesting"}
              className="pointer-events-auto bg-command-amber text-slate-950 hover:bg-amber-300"
            >
              {permissionStatus === "requesting" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
              {permissionStatus === "requesting" ? "Đang yêu cầu quyền..." : "Cho phép Camera & Micro"}
            </Button>
          )}
          {permissionStatus === "granted" && (
            <Button type="button" onClick={join} className="pointer-events-auto bg-command-brand text-white shadow-lg hover:bg-command-brand-hover">
              <Video className="h-4 w-4" aria-hidden="true" />
              Bắt đầu cuộc gọi
            </Button>
          )}
          {permissionStatus === "denied" && (
            <p className="flex max-w-xs items-center gap-2 text-sm text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Quyền bị từ chối. Vào Cài đặt trình duyệt để cấp quyền.
            </p>
          )}
        </div>
      )}

      {status === "connecting" && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center space-y-3 bg-slate-950/85 text-white">
          <Loader2 className="h-10 w-10 animate-spin text-command-cyan" aria-hidden="true" />
          <p className="text-sm font-medium">Đang kết nối...</p>
        </div>
      )}

      {status === "ended" && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center space-y-3 bg-slate-950/90 p-6 text-center text-white backdrop-blur-sm">
          <CheckCircle2 className="h-10 w-10 text-command-mint" aria-hidden="true" />
          <h2 className="text-xl font-bold">Cuộc gọi đã kết thúc</h2>
          <p className="text-sm text-slate-400">Buổi khám tư vấn đã hoàn tất.</p>
        </div>
      )}
    </div>
  );
}

function CallControlRail({
  status,
  isMicOn,
  isCamOn,
  toggleMic,
  toggleCam,
  endCall,
  onTranscript,
}: {
  status: string;
  isMicOn: boolean;
  isCamOn: boolean;
  toggleMic: () => void;
  toggleCam: () => void;
  endCall: () => void;
  onTranscript: () => void;
}) {
  if (status !== "connected") return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-700 bg-command-rail p-2.5 shadow-[0_12px_24px_rgba(0,0,0,0.2)]">
      <Button type="button" variant="outline" onClick={toggleMic} className={`border-slate-700 bg-slate-800 text-white hover:border-slate-500 hover:bg-slate-700 ${commandButton}`}>
        {isMicOn ? <Mic className="h-4 w-4 text-command-cyan" /> : <MicOff className="h-4 w-4 text-command-rose" />}
        {isMicOn ? "Tắt Mic" : "Bật Mic"}
      </Button>
      <Button type="button" variant="outline" onClick={toggleCam} className={`border-slate-700 bg-slate-800 text-white hover:border-slate-500 hover:bg-slate-700 ${commandButton}`}>
        {isCamOn ? <Camera className="h-4 w-4 text-command-cyan" /> : <CameraOff className="h-4 w-4 text-command-rose" />}
        {isCamOn ? "Tắt Camera" : "Bật Camera"}
      </Button>
      <Button type="button" onClick={() => undefined} className="bg-command-brand text-white shadow-[0_7px_16px_rgba(11,99,206,0.35)] hover:bg-command-brand-hover">
        <ImagePlus className="h-4 w-4" aria-hidden="true" />
        Chia sẻ ảnh răng
      </Button>
      <Button type="button" variant="outline" onClick={onTranscript} className={`border-cyan-900 bg-cyan-950/70 text-cyan-100 hover:bg-cyan-900 ${commandButton}`}>
        <Captions className="h-4 w-4 text-command-cyan" aria-hidden="true" />
        Live Transcript
        <span className="h-2 w-2 rounded-full bg-emerald-400" aria-label="Transcript đang hoạt động" />
      </Button>
      <Button type="button" onClick={endCall} className="ml-auto bg-command-rose text-white shadow-[0_7px_16px_rgba(225,29,72,0.25)] hover:bg-rose-500">
        <PhoneOff className="h-4 w-4" aria-hidden="true" />
        Rời phòng
      </Button>
    </div>
  );
}

function TranscriptCard({
  segments,
  isTranscriptActive,
  transcriptBottomRef,
  summarize,
  isSummarizing,
  summarizeError,
  onSummarize,
}: {
  segments: Array<{ id: string; speaker: string; text: string; created_at?: string }>;
  isTranscriptActive: boolean;
  transcriptBottomRef: React.RefObject<HTMLDivElement | null>;
  summarize: () => void;
  isSummarizing: boolean;
  summarizeError: unknown;
  onSummarize: () => void;
}) {
  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-[0_16px_32px_rgba(15,23,42,0.11)]">
      <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <MessagesSquare className="h-4 w-4 text-command-brand" aria-hidden="true" />
          <div>
            <h2 className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-slate-800">Phụ đề đối thoại thời gian thực</h2>
            <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">Live transcript · {segments.length} segments</p>
          </div>
        </div>
        <span className="flex items-center gap-2 self-start rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[10px] font-semibold text-emerald-700 sm:self-auto">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {isTranscriptActive ? "Đang nhận diện giọng nói" : "Chưa kết nối"}
        </span>
      </div>
      <div className="max-h-[390px] space-y-3 overflow-y-auto p-4">
        {segments.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center gap-2 text-center text-slate-400">
            <Captions className="h-7 w-7" aria-hidden="true" />
            <p className="max-w-xs text-xs">{isTranscriptActive ? "Đang chờ giọng nói... (agent worker đang lắng nghe)" : "Tham gia cuộc gọi để xem transcript."}</p>
          </div>
        ) : (
          segments.map((seg) => {
            const isDoctor = seg.speaker === "doctor";
            return (
              <div key={seg.id} className={`rounded-xl border p-3.5 ${isDoctor ? "border-blue-100 bg-blue-50/60" : "border-slate-200 bg-slate-50"}`}>
                <p className={`text-[11px] font-bold ${isDoctor ? "text-blue-800" : "text-slate-700"}`}>
                  {isDoctor ? "Bác sĩ" : "Bệnh nhân"} <span className="font-mono text-slate-400">{seg.created_at ? new Date(seg.created_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "12:45"}</span>
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-700">{seg.text}</p>
              </div>
            );
          })
        )}
        <div ref={transcriptBottomRef} />
      </div>
      <div className="flex flex-col gap-2 border-t border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
        {Boolean(summarizeError) && <p className="text-xs text-rose-600">{summarizeError instanceof Error ? summarizeError.message : "Lỗi khi tóm tắt"}</p>}
        <Button
          type="button"
          onClick={() => {
            summarize();
            onSummarize();
          }}
          disabled={isSummarizing || segments.length === 0}
          className="ml-auto bg-command-brand text-xs font-bold text-white hover:bg-command-brand-hover"
        >
          {isSummarizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {isSummarizing ? "Đang tóm tắt..." : "Tóm tắt → Phiếu điều trị"}
        </Button>
      </div>
    </section>
  );
}

function PatientAdminCard({ patientId }: { patientId?: string }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.08em] text-slate-700">
          <UserRound className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          Thông tin hành chính
        </h3>
        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] font-bold text-slate-600">{patientId || "BN-2024-089"}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-slate-100 pt-3 text-[11px]">
        <div><p className="text-slate-400">Họ & Tên</p><p className="mt-0.5 font-bold text-slate-800">Nguyễn Văn A</p></div>
        <div><p className="text-slate-400">Tuổi / Giới</p><p className="mt-0.5 font-bold text-slate-800">45 tuổi · Nam</p></div>
        <div><p className="text-slate-400">Nghề nghiệp</p><p className="mt-0.5 font-semibold text-slate-700">Kỹ sư xây dựng</p></div>
        <div><p className="text-slate-400">Điện thoại</p><p className="mt-0.5 font-mono font-semibold text-slate-700">0901 234 567</p></div>
      </div>
      <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-[10px]">
        <span className="text-slate-400">Trạng thái BHYT</span>
        <span className="flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 font-bold text-emerald-700"><BadgeCheck className="h-3 w-3" /> Đã xác thực</span>
      </div>
    </section>
  );
}

function ReportSidebar({
  showPanel,
  activeTab,
  setActiveTab,
  segments,
  medicalRecords,
  isLoadingRecords,
  selectedRecordId,
  setSelectedRecordId,
  selectedRecord,
  meta,
  isTranscriptActive,
  transcriptBottomRef,
  summarize,
  isSummarizing,
  summarizeError,
  onSummarize,
  appointment,
  navigate,
}: {
  showPanel: boolean;
  activeTab: "record" | "transcript";
  setActiveTab: (tab: "record" | "transcript") => void;
  segments: Array<{ id: string; speaker: string; text: string; created_at?: string }>;
  medicalRecords?: Array<Record<string, any>>;
  isLoadingRecords: boolean;
  selectedRecordId: string | null;
  setSelectedRecordId: (id: string) => void;
  selectedRecord?: Record<string, any>;
  meta?: Record<string, any>;
  isTranscriptActive: boolean;
  transcriptBottomRef: React.RefObject<HTMLDivElement | null>;
  summarize: () => void;
  isSummarizing: boolean;
  summarizeError: unknown;
  onSummarize: () => void;
  appointment?: { patient_id: string };
  navigate: ReturnType<typeof useNavigate>;
}) {
  if (!showPanel) return null;
  return (
    <aside className="flex min-h-[680px] flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-[0_20px_42px_rgba(15,23,42,0.2)] lg:h-[calc(100vh-10.5rem)]">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-gradient-to-r from-slate-50 to-blue-50/60 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-command-brand"><ClipboardPlus className="h-4 w-4" /></div>
          <div><h2 className="text-[14px] font-extrabold text-slate-900">Hồ sơ lâm sàng & báo cáo</h2><p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-slate-400">Clinical chart · Live session</p></div>
        </div>
        <span className="rounded-lg border border-blue-100 bg-white px-2.5 py-2 font-mono text-[10px] font-bold text-blue-700">ICD-10<br /><span className="text-slate-700">K05.10</span></span>
      </div>
      <div className="flex shrink-0 border-b border-slate-200 bg-white">
        <Button type="button" variant="ghost" onClick={() => setActiveTab("record")} className={`h-11 flex-1 rounded-none text-[11px] font-bold ${activeTab === "record" ? "border-b-2 border-command-brand text-command-brand" : "text-slate-500"}`}>
          <FileText className="h-3.5 w-3.5" /> Hồ sơ bệnh án
        </Button>
        <Button type="button" variant="ghost" onClick={() => setActiveTab("transcript")} className={`h-11 flex-1 rounded-none text-[11px] font-bold ${activeTab === "transcript" ? "border-b-2 border-command-brand text-command-brand" : "text-slate-500"}`}>
          <Captions className="h-3.5 w-3.5" /> Transcript {segments.length > 0 && <span className="rounded-full bg-command-brand px-1.5 py-0.5 text-[9px] text-white">{segments.length > 99 ? "99+" : segments.length}</span>}
        </Button>
      </div>
      {activeTab === "record" ? (
        <>
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-2 text-xs text-slate-500">
            {isLoadingRecords ? <span className="animate-pulse">Đang tải...</span> : <span>{medicalRecords?.length ?? 0} hồ sơ</span>}
            <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400"><ScanLine className="h-3.5 w-3.5" /> Chart</span>
          </div>
          {medicalRecords && medicalRecords.length > 0 && (
            <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50/80 p-3">
              {medicalRecords.map((record, index) => (
                <Button key={record.id as string} type="button" variant="outline" size="sm" onClick={() => setSelectedRecordId(record.id as string)} className={`shrink-0 text-[10px] ${selectedRecordId === (record.id as string) ? "border-command-brand bg-command-brand text-white hover:bg-command-brand-hover hover:text-white" : "border-slate-300 bg-white text-slate-600"}`}>
                  #{index + 1} · {new Date(record.created_at).toLocaleDateString("vi-VN")}
                </Button>
              ))}
            </div>
          )}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-4">
            {!medicalRecords || medicalRecords.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">{isLoadingRecords ? "Đang tải hồ sơ..." : "Chưa có hồ sơ bệnh án nào."}</p>
            ) : !selectedRecord ? null : (
              <>
                <PatientAdminCard patientId={appointment?.patient_id} />
                {meta?.source === "dentai" ? <DentAIResultPanel meta={meta as DentAIMetadata} /> : meta && <TeleAiMetadataCard meta={meta} />}
                {meta && selectedRecord.ai_diagnosis_text && <div className="border-t border-dashed border-slate-300" />}
                {selectedRecord.ai_diagnosis_text && <ReportTextCard icon={<Sparkles className="h-3.5 w-3.5" />} label="Nhận định sơ bộ AI" text={selectedRecord.ai_diagnosis_text} tone="blue" />}
                {selectedRecord.doctor_diagnosis && <ReportTextCard icon={<Stethoscope className="h-3.5 w-3.5" />} label="Chẩn đoán bác sĩ" text={selectedRecord.doctor_diagnosis} tone="emerald" />}
                {selectedRecord.prescription && <ReportTextCard icon={<FileText className="h-3.5 w-3.5" />} label="Đơn thuốc" text={selectedRecord.prescription} tone="amber" />}
                <Button type="button" variant="outline" onClick={() => navigate(`/medical-records/${selectedRecord.id}`)} className="w-full border-blue-200 text-xs font-bold text-command-brand hover:bg-blue-50"><FileText className="h-3.5 w-3.5" /> Xem hồ sơ đầy đủ <ChevronRight className="ml-auto h-3.5 w-3.5" /></Button>
              </>
            )}
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/60 p-4">
          <TranscriptCard segments={segments} isTranscriptActive={isTranscriptActive} transcriptBottomRef={transcriptBottomRef} summarize={summarize} isSummarizing={isSummarizing} summarizeError={summarizeError} onSummarize={onSummarize} />
        </div>
      )}
      <div className="flex shrink-0 gap-2 border-t border-slate-200 bg-white p-3">
        <Button type="button" onClick={() => appointment?.patient_id && navigate(`/doctor/patients/${appointment.patient_id}`)} disabled={!appointment?.patient_id} className="flex-1 bg-command-brand text-[11px] font-bold text-white shadow-[0_7px_14px_rgba(11,99,206,0.24)] hover:bg-command-brand-hover"><CircleCheck className="h-4 w-4" /> Lưu kết luận & hoàn tất ca</Button>
        <Button type="button" variant="outline" className="border-slate-300 px-3 text-[11px] font-semibold text-slate-700"><Printer className="h-4 w-4" /> <span className="hidden sm:inline">In PDF</span></Button>
      </div>
    </aside>
  );
}

function TeleAiMetadataCard({ meta }: { meta: Record<string, any> }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.06em] text-slate-700"><Sparkles className="h-3.5 w-3.5 text-command-brand" /> AI thu thập</h3>
      {meta.chief_complaint && <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-semibold leading-relaxed text-slate-800">{meta.chief_complaint}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {meta.duration && <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-600"><b className="block text-[9px] uppercase text-slate-400">Thời gian</b>{meta.duration}</span>}
        {meta.severity && <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-600"><b className="block text-[9px] uppercase text-slate-400">Mức độ</b><SeverityBadge level={meta.severity} /></span>}
        {meta.urgency_level && <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[10px] text-slate-600"><b className="block text-[9px] uppercase text-slate-400">Urgency</b><UrgencyBadge level={meta.urgency_level} /></span>}
      </div>
      {meta.symptoms?.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{(meta.symptoms as string[]).map((symptom) => <span key={symptom} className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">{symptom}</span>)}</div>}
      {meta.confidence != null && <div className="mt-3"><div className="flex justify-between text-[10px] text-slate-500"><span>Độ tin cậy AI</span><span className="font-bold text-slate-800">{Math.round(meta.confidence * 100)}%</span></div><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-command-brand" style={{ width: `${Math.round(meta.confidence * 100)}%` }} /></div></div>}
      {meta.recommend_emergency && <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> AI cảnh báo: bệnh nhân có thể cần cấp cứu. Xác nhận ngay!</div>}
    </section>
  );
}

function ReportTextCard({ icon, label, text, tone }: { icon: React.ReactNode; label: string; text: string; tone: "blue" | "emerald" | "amber" }) {
  const styles = { blue: "border-blue-200 bg-blue-50/70", emerald: "border-emerald-200 bg-emerald-50/70", amber: "border-amber-200 bg-amber-50/70" };
  return <section className={`rounded-xl border p-4 ${styles[tone]}`}><h3 className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.06em] text-slate-700">{icon}{label}</h3><p className="mt-2 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-700">{text}</p></section>;
}

export default function VideoCallPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const [showPanel, setShowPanel] = useState(true);
  const [activeTab, setActiveTab] = useState<"record" | "transcript">("record");
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [showTreatmentModal, setShowTreatmentModal] = useState(false);
  const [showA4ReportModal, setShowA4ReportModal] = useState(false);
  const transcriptBottomRef = useRef<HTMLDivElement>(null);
  const [editedRecord, setEditedRecord] = useState<Record<string, string>>({});
  const [doctorConclusion, setDoctorConclusion] = useState<string>("");
  const [patientOccupation, setPatientOccupation] = useState<string>("Nhân viên văn phòng / Tự do");
  const [isSavingDiagnose, setIsSavingDiagnose] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const { status, errorMessage, isMicOn, isCamOn, permissionStatus, requestPermissions, toggleMic, toggleCam, join, endCall, localVideoRef, remoteVideoRef } = useVideoCall(appointmentId!);
  const isTranscriptActive = status === "connected" || status === "ended";
  const { segments, treatmentRecord, summarize, isSummarizing, summarizeError } = useTranscript(appointmentId!, isTranscriptActive);

  useEffect(() => { transcriptBottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [segments.length]);
  useEffect(() => {
    if (!showTreatmentModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowTreatmentModal(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showTreatmentModal]);

  useEffect(() => {
    if (!treatmentRecord) return;
    setEditedRecord({
      trieu_chung: treatmentRecord.trieu_chung ?? "",
      tien_su: treatmentRecord.tien_su ?? "",
      kham_lam_sang: treatmentRecord.kham_lam_sang ?? "",
      chan_doan_so_bo: treatmentRecord.chan_doan_so_bo ?? "",
      huong_dieu_tri: treatmentRecord.huong_dieu_tri ?? "",
    });
    // Trích xuất kết luận tổng hợp từ AI
    const conclusion =
      treatmentRecord.ket_luan ||
      [treatmentRecord.chan_doan_so_bo, treatmentRecord.huong_dieu_tri]
        .filter(Boolean)
        .join("\n\nLời dặn & Hướng điều trị: ") ||
      "Bệnh nhân được tư vấn tình trạng răng miệng qua video call, cần chú ý vệ sinh răng miệng đúng cách và tái khám nếu có dấu hiệu đau sưng.";
    setDoctorConclusion(conclusion);
    setIsSaved(false);
  }, [treatmentRecord]);

  const { data: appointment } = useQuery({ queryKey: ["appointment", appointmentId], queryFn: () => appointmentApi.getById(appointmentId!), enabled: Boolean(appointmentId) });
  const { data: patientDetail } = useQuery({
    queryKey: ["patientDetail", appointment?.patient_id],
    queryFn: () => doctorApi.getPatientDetail(appointment?.patient_id!),
    enabled: Boolean(appointment?.patient_id),
  });
  const { data: roomStatus, refetch } = useQuery({ queryKey: ["video", "room", appointmentId], queryFn: () => videoApi.getRoomStatus(appointmentId!), refetchInterval: status === "idle" ? 4000 : false, enabled: Boolean(appointmentId) });
  const { data: medicalRecords, isLoading: isLoadingRecords } = useMedicalRecordsByPatient(appointment?.patient_id);

  useEffect(() => {
    if (!medicalRecords || medicalRecords.length === 0) return;
    const linked = medicalRecords.find((record) => appointment?.chat_session_id && record.chat_session_id === appointment.chat_session_id);
    setSelectedRecordId((linked ?? medicalRecords[0]).id as string);
  }, [medicalRecords, appointment]);
  useEffect(() => { if (status === "ended") refetch(); }, [status, refetch]);

  const selectedRecord = medicalRecords?.find((record) => (record.id as string) === selectedRecordId);
  const meta = selectedRecord?.ai_result_metadata as Record<string, any> | undefined;

  // Xử lý lưu chẩn đoán & mở ngay tờ A4
  const handleSaveAndOpenA4 = async () => {
    setIsSavingDiagnose(true);
    try {
      await doctorApi.diagnose({
        appointment_id: appointmentId!,
        diagnosis: doctorConclusion || editedRecord.chan_doan_so_bo || "Đã hoàn thành tư vấn trực tuyến.",
        prescription: editedRecord.huong_dieu_tri || undefined,
      });
      setIsSaved(true);
    } catch (err) {
      console.error("Lưu chẩn đoán:", err);
    } finally {
      setIsSavingDiagnose(false);
      setShowTreatmentModal(false);
      setShowA4ReportModal(true);
    }
  };

  return (
    <div className="relative left-1/2 -my-6 min-h-[calc(100vh-4rem)] w-screen -translate-x-1/2 overflow-x-clip bg-command-page font-sans text-slate-900">
      <WorkspaceHeader
        appointment={appointment}
        status={status}
        navigate={navigate}
        showPanel={showPanel}
        onTogglePanel={() => setShowPanel((value) => !value)}
        onOpenA4={() => setShowA4ReportModal(true)}
      />
      <main className="mx-auto max-w-[1400px] px-4 py-5 md:px-5">
        <div className={`grid items-start gap-5 ${showPanel ? "lg:grid-cols-[minmax(0,1.28fr)_minmax(380px,0.82fr)]" : "grid-cols-1"}`}>
          <section className="min-w-0">
            <VideoStage status={status} roomStatus={roomStatus} permissionStatus={permissionStatus} requestPermissions={requestPermissions} join={join} localVideoRef={localVideoRef} remoteVideoRef={remoteVideoRef} appointment={appointment} />
            {errorMessage && <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{errorMessage}</div>}
            <CallControlRail status={status} isMicOn={isMicOn} isCamOn={isCamOn} toggleMic={toggleMic} toggleCam={toggleCam} endCall={endCall} onTranscript={() => setActiveTab("transcript")} />
            <TranscriptCard segments={segments} isTranscriptActive={isTranscriptActive} transcriptBottomRef={transcriptBottomRef} summarize={summarize} isSummarizing={isSummarizing} summarizeError={summarizeError} onSummarize={() => setShowTreatmentModal(true)} />
          </section>
          <ReportSidebar showPanel={showPanel} activeTab={activeTab} setActiveTab={setActiveTab} segments={segments} medicalRecords={medicalRecords} isLoadingRecords={isLoadingRecords} selectedRecordId={selectedRecordId} setSelectedRecordId={setSelectedRecordId} selectedRecord={selectedRecord} meta={meta} isTranscriptActive={isTranscriptActive} transcriptBottomRef={transcriptBottomRef} summarize={summarize} isSummarizing={isSummarizing} summarizeError={summarizeError} onSummarize={() => setShowTreatmentModal(true)} appointment={appointment} navigate={navigate} />
        </div>
        <footer className="mt-4 flex flex-col gap-2 border-t border-slate-700/70 px-1 pt-3 text-[10px] text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-4"><span className="flex items-center gap-1.5 font-semibold text-emerald-300"><ShieldCheck className="h-3.5 w-3.5" /> HIPAA & HL7/FHIR Compliant</span><span>DICOM / PACS Connected</span></div>
          <span className="flex items-center gap-1.5"><LockKeyhole className="h-3.5 w-3.5" /> Đường truyền mã hóa đầu cuối · E2EE 256-bit</span>
        </footer>
      </main>

      {/* Modal 1: Biên tập & Xác nhận Kết luận tư vấn */}
      {showTreatmentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="treatment-dialog-title">
          <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50/70">
              <div>
                <h2 id="treatment-dialog-title" className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <ClipboardPlus className="h-5 w-5 text-blue-600" /> Tóm tắt & Kết luận tư vấn trực tuyến
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">AI trích xuất tự động từ lời thoại – Bác sĩ có thể chỉnh sửa trước khi xuất A4</p>
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setShowTreatmentModal(false)} className="text-slate-400 hover:bg-slate-200/80 hover:text-slate-700" aria-label="Đóng"><X className="h-5 w-5" /></Button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              {isSummarizing && !treatmentRecord ? (
                <div className="flex flex-col items-center gap-3 py-10 text-sm text-slate-600">
                  <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
                  <p className="font-medium">AI đang đọc toàn bộ transcript và tổng hợp kết luận...</p>
                </div>
              ) : treatmentRecord ? (
                <>
                  {/* Ô 1: Kết luận của bác sĩ tư vấn (quan trọng nhất) */}
                  <div className="rounded-xl border-2 border-blue-500/40 bg-blue-50/40 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <label htmlFor="doctor-conclusion-text" className="text-xs font-bold uppercase tracking-wide text-blue-900 flex items-center gap-1.5">
                        <span>🩺</span> 4. Kết luận của Bác sĩ tư vấn (AI trích xuất)
                      </label>
                      <span className="text-[10px] font-semibold text-blue-700 bg-white border border-blue-200 px-2.5 py-0.5 rounded-full shadow-xs">
                        Sẽ in vào Mục 4 tờ A4
                      </span>
                    </div>
                    <Textarea
                      id="doctor-conclusion-text"
                      rows={5}
                      value={doctorConclusion}
                      onChange={(event) => {
                        setDoctorConclusion(event.target.value);
                        setIsSaved(false);
                      }}
                      placeholder="Nhập hoặc chỉnh sửa đoạn văn kết luận chẩn đoán và dặn dò của bác sĩ tư vấn..."
                      className="resize-y border-slate-300 bg-white text-sm font-medium leading-relaxed text-slate-900 focus-visible:ring-blue-600"
                    />
                    <p className="text-[11px] text-slate-500">
                      💡 Bác sĩ có thể gõ trực tiếp để bổ sung hoặc hiệu chỉnh đoạn kết luận này trước khi bấm Lưu.
                    </p>
                  </div>

                  {/* Ô 2: Nghề nghiệp bệnh nhân (bổ sung cho mục 1 tờ A4) */}
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <label htmlFor="patient-occupation" className="text-xs font-bold text-slate-700 whitespace-nowrap">
                      Nghề nghiệp bệnh nhân:
                    </label>
                    <input
                      id="patient-occupation"
                      type="text"
                      value={patientOccupation}
                      onChange={(e) => setPatientOccupation(e.target.value)}
                      placeholder="VD: Giáo viên, Nhân viên văn phòng, Kinh doanh..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Ô 3: Chi tiết lâm sàng mở rộng (Collapsible) */}
                  <details className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 group">
                    <summary className="cursor-pointer select-none text-xs font-semibold text-slate-700 hover:text-blue-600 flex items-center justify-between">
                      <span>🔬 Xem các trường trích xuất lâm sàng chi tiết</span>
                      <span className="text-[10px] text-slate-400 group-open:rotate-180 transition-transform">▼</span>
                    </summary>
                    <div className="mt-3 space-y-3 pt-3 border-t border-slate-200">
                      {[
                        { key: "trieu_chung", label: "Triệu chứng", rows: 2 },
                        { key: "tien_su", label: "Tiền sử bệnh", rows: 2 },
                        { key: "kham_lam_sang", label: "Khám lâm sàng", rows: 2 },
                        { key: "chan_doan_so_bo", label: "Chẩn đoán sơ bộ", rows: 2 },
                        { key: "huong_dieu_tri", label: "Hướng điều trị & Đơn thuốc", rows: 3 },
                      ].map(({ key, label, rows }) => (
                        <div key={key}>
                          <label htmlFor={`treatment-${key}`} className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">
                            {label}
                          </label>
                          <Textarea
                            id={`treatment-${key}`}
                            rows={rows}
                            value={editedRecord[key] ?? ""}
                            onChange={(event) => {
                              setEditedRecord((previous) => ({ ...previous, [key]: event.target.value }));
                              setIsSaved(false);
                            }}
                            placeholder="Không có thông tin – có thể nhập tay"
                            className="resize-y border-slate-200 bg-white text-xs leading-relaxed"
                          />
                        </div>
                      ))}

                      {treatmentRecord.raw_transcript && (
                        <details className="pt-1">
                          <summary className="cursor-pointer select-none text-[11px] text-slate-400 hover:text-slate-600">
                            Xem lại lời thoại (transcript gốc)
                          </summary>
                          <pre className="mt-1.5 max-h-32 overflow-x-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2.5 text-[10px] leading-relaxed text-slate-600">
                            {treatmentRecord.raw_transcript}
                          </pre>
                        </details>
                      )}
                    </div>
                  </details>
                </>
              ) : (
                <p className="py-8 text-center text-sm text-slate-500">Chưa có dữ liệu tóm tắt.</p>
              )}
            </div>

            {treatmentRecord && (
              <div className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50/60 px-6 py-4">
                {isSaved && (
                  <p className="flex items-center justify-center gap-1 text-xs font-semibold text-emerald-600">
                    <CheckCircle2 className="h-4 w-4" /> Đã lưu kết luận vào hồ sơ bệnh án
                  </p>
                )}
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  {/* Nút hành động chính: Lưu & Mở tờ A4 */}
                  <Button
                    type="button"
                    onClick={handleSaveAndOpenA4}
                    disabled={isSavingDiagnose}
                    className="flex-1 bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 shadow transition-all py-2.5 cursor-pointer active:scale-95"
                  >
                    {isSavingDiagnose ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> Đang lưu...
                      </>
                    ) : (
                      <>
                        <Printer className="h-4 w-4 mr-1.5" /> 💾 Lưu & Xuất phiếu khám (A4)
                      </>
                    )}
                  </Button>

                  {/* Nút xem trước không cần lưu */}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowTreatmentModal(false);
                      setShowA4ReportModal(true);
                    }}
                    className="border-slate-300 text-slate-700 hover:bg-slate-100"
                  >
                    Xem trước A4
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowTreatmentModal(false)}
                    className="text-slate-500 hover:text-slate-700"
                  >
                    Đóng
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal 2: Bản in Phiếu khám A4 chuẩn y tế (4 mục) */}
      <ConsultationReportA4Modal
        isOpen={showA4ReportModal}
        onClose={() => setShowA4ReportModal(false)}
        patientInfo={{
          fullName: patientDetail?.patient?.full_name || "BỆNH NHÂN",
          dateOfBirth: patientDetail?.patient?.date_of_birth,
          gender: patientDetail?.patient?.gender,
          occupation: patientOccupation,
          phoneNumber: (patientDetail?.patient as any)?.phone_number,
          address: (patientDetail?.patient as any)?.address,
          patientId: appointment?.patient_id,
        }}
        aiRecord={{
          dentalCaseId: meta?.dental_case_id,
          annotatedUrl: meta?.images?.[0]?.annotated_url,
          clinicalCaption: meta?.images?.[0]?.caption || selectedRecord?.ai_diagnosis_text,
          meta: meta as any,
        }}
        appointmentReason={appointment?.reason}
        appointmentId={appointmentId}
        scheduledAt={appointment?.scheduled_at}
        doctorConclusion={doctorConclusion}
      />
    </div>
  );
}
