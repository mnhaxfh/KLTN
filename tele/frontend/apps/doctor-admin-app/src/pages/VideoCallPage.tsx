import { useEffect, useRef, useState, useCallback, type ReactNode } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays, Clock, UserRound,
  observeJoinWindow, useJoinWindowRefresh, Button, CallStage, Card, Disclosure, Message, SkeletonCard,
  formatVietnamAppointmentDate, formatVietnamTime,
  useUI, ConclusionPanel, Tabs, TabsList, TabsTrigger, TabsContent,
} from "@app/ui";
import { api } from "../api";
import { createVideoApi, createAppointmentApi, createDoctorApi, createMedicalRecordApi, refreshAppointmentViews, useAuthStore } from "@app/api-client";
import { useVideoCall } from "../hooks/useVideoCall";
import { useCallMedicalRecords } from "../hooks/useMedicalRecords";
import { useTranscript } from "../hooks/useTranscript";
import { useConclusionDraft } from "../hooks/useConclusionDraft";
import { useClinicalContext } from "../hooks/useClinicalContext";
import type { ClinicalContextResponse } from "../lib/clinicalContext";
import { useLiveScribe } from "../hooks/useLiveScribe";
import LiveScribeDraft from "../components/LiveScribeDraft";
import CallTranscript from "../components/CallTranscript";
import CompletedCallHistory from "../components/CompletedCallHistory";
import { previousMedicalRecords, type PatientMedicalRecord } from "../lib/medicalRecordTimeline";
import { appendLiveScribe, hasLiveScribeContent } from "../lib/liveScribeInsertion";
import { DIAGNOSIS_LIMIT_MESSAGE, exceedsDiagnosisLimit } from "../lib/diagnosisLimit";
import type { AppointmentOut, TranscriptSegmentOut, TranscriptGapOut } from "@app/api-client";
import ToothImagesPanel from "../components/ToothImagesPanel";
import ConsultationReportA4Modal from "../components/ConsultationReportA4Modal";
import { useConsultationPdf } from "../hooks/useConsultationPdf";
import { resolveCallClinicalView } from "../lib/callClinicalView";
import "./VideoCallPage.css";
import "./VideoCallAccessibility.css";

const videoApi = createVideoApi(api);
const appointmentApi = createAppointmentApi(api);
const doctorApi = createDoctorApi(api);
const recordApi = createMedicalRecordApi(api);

function PatientAdminCard({ patient, isLoading, isError, onRetry }: {
  patient?: Awaited<ReturnType<typeof doctorApi.getPatientDetail>>["patient"];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  if (isLoading) return <div data-patient-card><div aria-busy="true" role="status" aria-label="Đang tải thông tin bệnh nhân"><SkeletonCard /></div></div>;
  if (isError) return <Card data-patient-card className="space-y-3 p-4"><Message severity="error" text="Không tải được thông tin bệnh nhân." /><Button type="button" variant="outline" onClick={onRetry}>Thử lại thông tin bệnh nhân</Button></Card>;
  if (!patient) return <Card data-patient-card className="p-4"><Message severity="info" text="Chưa có thông tin bệnh nhân. Kiểm tra lại lịch hẹn." /></Card>;
  const history = patient.medical_history?.trim();
  const gender = patient.gender === "male" ? "Nam" : patient.gender === "female" ? "Nữ" : null;
  const [birthYear, birthMonth, birthDay] = patient.date_of_birth?.split("-").map(Number) ?? [];
  const [day, month, year] = formatVietnamAppointmentDate(new Date()).split("/").map(Number);
  const age = birthYear && birthMonth && birthDay
    ? year - birthYear - Number(month * 100 + day < birthMonth * 100 + birthDay)
    : null;
  return <Card data-patient-card className="min-w-0 border border-border px-3">
    <Disclosure label={<span className="min-w-0 break-words font-semibold text-foreground">{patient.full_name || "Thông tin bệnh nhân"}</span>}>
      <dl className="grid grid-cols-2 gap-3 border-t border-border py-3 text-sm">
        {[
          { label: "Giới tính", value: gender },
          { label: "Ngày sinh", value: patient.date_of_birth },
          { label: "Tuổi", value: age !== null && age >= 0 ? `${age} tuổi` : null },
          { label: "Điện thoại", value: patient.phone_number },
        ].map(({ label, value }) => <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="break-words">{value || "Chưa cập nhật"}</dd>
        </div>)}
        <div className="col-span-2 min-w-0">
          <dt className="text-xs text-muted-foreground">Địa chỉ</dt>
          <dd className="break-words">{patient.address || "Chưa cập nhật"}</dd>
        </div>
        {history && <div className="col-span-2 min-w-0">
          <dt className="text-xs text-muted-foreground">Ghi chú tiền sử</dt>
          <dd className="whitespace-pre-wrap break-words">{history}</dd>
        </div>}
      </dl>
    </Disclosure>
  </Card>;
}

function CallAppointmentSummary({ appointment }: { appointment: AppointmentOut }) {
  const start = formatVietnamTime(appointment.scheduled_at);
  const time = appointment.scheduled_end_at ? `${start} – ${formatVietnamTime(appointment.scheduled_end_at)}` : start;
  return <Card role="region" aria-label="Tóm tắt lịch khám" className="border border-border p-3">
    <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
      <CalendarDays size={18} className="shrink-0 text-primary" aria-hidden />Tóm tắt lịch khám
    </h3>
    <dl className="space-y-3 text-sm">
      {[
        { label: "Ngày khám", icon: CalendarDays, value: formatVietnamAppointmentDate(appointment.scheduled_at) },
        { label: "Bác sĩ khám", icon: UserRound, value: appointment.doctor_name?.trim() || "Chưa cập nhật" },
        { label: "Giờ khám", icon: Clock, value: `${time} (GMT+7)` },
      ].map(({ label, icon: Icon, value }) => <div key={label} className="relative pl-6">
        <dt className="text-xs text-muted-foreground">
          <Icon size={16} className="absolute left-0 top-0.5" aria-hidden />{label}
        </dt>
        <dd className="mt-0.5 break-words">{value}</dd>
      </div>)}
      <div>
        <dt className="text-xs text-muted-foreground">Lý do tư vấn</dt>
        <dd className="mt-0.5 whitespace-pre-wrap break-words">{appointment.reason?.trim() || "Chưa cập nhật"}</dd>
      </div>
    </dl>
  </Card>;
}

type ClinicalTab = "ai" | "history" | "current";

function ReportPanel({
  activeTab, setActiveTab, segments, gaps, medicalRecords, isLoadingRecords, isRecordsError, onRetryRecords,
  appointment, patientCard, currentMeta, currentAiSummary, clinicalContext,
  isLoadingContext, contextError, onRetryContext, isTranscriptActive,
  isLoadingTranscript, isTranscriptError, onRetryTranscript, liveScribe, appointmentId, callIndicator, historyCallId,
}: {
  activeTab: ClinicalTab;
  setActiveTab: (tab: ClinicalTab) => void;
  segments: readonly TranscriptSegmentOut[];
  gaps: readonly TranscriptGapOut[];
  medicalRecords?: PatientMedicalRecord[];
  isLoadingRecords: boolean;
  isRecordsError: boolean;
  onRetryRecords: () => void;
  appointment?: AppointmentOut;
  patientCard: ReactNode;
  currentMeta?: Record<string, any>;
  currentAiSummary?: string;
  clinicalContext?: ClinicalContextResponse | null;
  isLoadingContext: boolean;
  contextError: boolean;
  onRetryContext: () => void;
  isTranscriptActive: boolean;
  isLoadingTranscript: boolean;
  isTranscriptError: boolean;
  onRetryTranscript: () => void;
  liveScribe?: ReactNode;
  appointmentId: string;
  callIndicator: ReactNode;
  historyCallId: string | null;
}) {
  const previousRecords = previousMedicalRecords(medicalRecords, appointmentId);
  const { identity } = useUI();
  const patientId = appointment?.patient_id;
  const clinicalLoading = isLoadingRecords || isLoadingContext;
  const clinicalError = isRecordsError || contextError;
  const history = useQuery({
    queryKey: ["appointments", "completed-call-history", identity, patientId, appointmentId, historyCallId],
    queryFn: ({ signal }) => appointmentApi.getCompletedHistory(appointmentId, historyCallId, signal),
    enabled: Boolean(patientId && appointmentId),
    gcTime: 0,
    retry: false,
    refetchInterval: historyCallId ? 30_000 : false,
  });
  const completedAppointments = history.isError ? [] : history.data ?? [];
  return <Tabs value={activeTab} onValueChange={tab => setActiveTab(tab as ClinicalTab)} className="doctor-call-tabs">
    <TabsList>
      <TabsTrigger value="ai">AI hỗ trợ tư vấn online</TabsTrigger>
      <TabsTrigger value="current">Hồ sơ tư vấn online</TabsTrigger>
      <TabsTrigger value="history">Hồ sơ cũ{completedAppointments.length > 0 ? ` (${completedAppointments.length})` : ""}</TabsTrigger>
    </TabsList>
    <TabsContent value="ai" forceMount>
      <div className="doctor-call-tab-scroll space-y-3" role="region" aria-label="AI hỗ trợ tư vấn online" tabIndex={0}>
        <CallTranscript segments={segments} gaps={gaps} active={isTranscriptActive} visible={activeTab === "ai"}
          loading={isLoadingTranscript} error={isTranscriptError} onRetry={onRetryTranscript} />
        {liveScribe}
      </div>
    </TabsContent>
    <TabsContent value="current" forceMount>
      <div className="doctor-call-tab-scroll space-y-3" role="region" aria-label="Hồ sơ tư vấn online" tabIndex={0}>
        {patientCard}
        {appointment && <CallAppointmentSummary appointment={appointment} />}
        <ToothImagesPanel currentMeta={currentMeta} context={clinicalContext} previousRecords={previousRecords}
          loading={clinicalLoading} error={clinicalError}
          onRetry={() => { onRetryContext(); onRetryRecords(); }} viewerHeaderExtra={callIndicator} />
        {(currentAiSummary || (!clinicalLoading && !clinicalError)) && <Card role="region" aria-label="Chẩn đoán AI" className="border border-border p-3">
          <h3 className="mb-2 text-sm font-semibold">Chẩn đoán AI</h3>
          {currentAiSummary ? <p className="whitespace-pre-wrap break-words text-sm">{currentAiSummary}</p>
            : <p className="text-sm text-muted-foreground">Chưa có chẩn đoán AI cho ca này.</p>}
        </Card>}
      </div>
    </TabsContent>
    <TabsContent value="history" forceMount>
      <div className="doctor-call-tab-scroll space-y-3" role="region" aria-label="Hồ sơ cũ" tabIndex={0}>
        <CompletedCallHistory rows={completedAppointments} patientId={patientId} appointmentId={appointmentId}
          callId={historyCallId} active={activeTab === "history"}
          loading={history.isLoading} error={history.isError} onRetry={() => void history.refetch()} />
      </div>
    </TabsContent>
  </Tabs>;
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
function DoctorCall() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { identity, confirm, notify } = useUI();
  const savePending = useRef(false);
  const alive = useRef(true);
  const confirmedDiagnosis = useRef<string | null>(null);
  const uncertainDiagnosis = useRef<string | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const [savedReportRecord, setSavedReportRecord] = useState<{ appointmentId: string; id: string } | null>(null);
  const [diagnoseSaveError, setDiagnoseSaveError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ClinicalTab>("ai");
  const [readingMode, setReadingMode] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showA4, setShowA4] = useState(false);
  const { run: saveConsultationPdf, error: pdfError } = useConsultationPdf();

  const [doctorConclusion, setDoctorConclusion] = useState<string>("");
  const [isDraft, setIsDraft] = useState(false);
  const [manualConclusion, setManualConclusion] = useState(false);
  const [hideBulkSuggestions, setHideBulkSuggestions] = useState(false);
  const [confirmingSave, setConfirmingSave] = useState(false);
  const conclusionEditRevision = useRef(0);
  const summarizingRef = useRef(false);
  const [isSavingDiagnose, setIsSavingDiagnose] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  // Track if there are unsaved changes
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const userId = useAuthStore(state => state.user?.id);
  const persistConclusionDraft = manualConclusion && (hasUnsaved || (!doctorConclusion.trim() && !isSaved));
  const conclusionDraft = useConclusionDraft(userId, appointmentId, doctorConclusion, persistConclusionDraft, hideBulkSuggestions);
  const initialConclusionRef = useRef<string>("");
  const loadedConclusionRecord = useRef<string | null>(null);
  const joinAllowed = useRef(false);
  const roomSnapshotRef = useRef<object | null>(null);
  const [rejectedSnapshot, setRejectedSnapshot] = useState<object | null>(null);

  const {
    status, transcriptRoomName, errorMessage, peerLeft, isMicOn, isCamOn, permissionStatus,
    requestPermissions, toggleMic, toggleCam, join, endCall,
    localVideoRef, remoteVideoRef,
  } = useVideoCall(appointmentId!, {
    canJoin: () => joinAllowed.current,
    onJoinRejected: () => {
      // Query giữ dữ liệu cũ khi đang tải lại. Khóa ngay dữ liệu vừa bị từ chối,
      // chờ GET thành công trả về trạng thái mới từ máy chủ.
      joinAllowed.current = false;
      setRejectedSnapshot(roomSnapshotRef.current);
      void queryClient.invalidateQueries({ queryKey: ["video", "room", appointmentId, identity] });
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId, identity] });
      void queryClient.invalidateQueries({ queryKey: ["appointments"] });
    },
  });

  const isTranscriptActive = status === "connected" || status === "ended";
  const liveScribe = useLiveScribe(appointmentId!, status);
  const { segments, gaps, summarize, isSummarizing, summarizeError, isLoading: isLoadingTranscript, isError: isTranscriptError, refetch: refetchTranscript } = useTranscript(appointmentId!, isTranscriptActive, transcriptRoomName);

  const handleDoctorConclusionChange = useCallback((v: string) => {
    conclusionEditRevision.current++;
    setManualConclusion(true);
    setDoctorConclusion(v);
    setIsDraft(false);
    setIsSaved(false);
    setHasUnsaved(v !== initialConclusionRef.current);
  }, []);

  async function handleSummarize(mode: "replace" | "append") {
    if (summarizingRef.current || savePending.current) return;
    summarizingRef.current = true;
    const editRevision = conclusionEditRevision.current;
    const sessionRevision = useAuthStore.getState().revision;
    try {
      const treatmentRecord = await summarize();
      if (!alive.current || sessionRevision !== useAuthStore.getState().revision) return;
      if (editRevision !== conclusionEditRevision.current) {
        notify({ severity: "info", summary: "Đã giữ nội dung bác sĩ vừa sửa", detail: "Bản tóm tắt từ transcript chưa được chèn." });
        return;
      }
      const aiText = treatmentRecord.ket_luan ||
        [treatmentRecord.chan_doan_so_bo, treatmentRecord.huong_dieu_tri].filter(Boolean).join("\n\nLời dặn & Hướng điều trị: ") ||
        "Bệnh nhân được tư vấn tình trạng răng miệng qua video call.";
      handleDoctorConclusionChange(mode === "append" && doctorConclusion.trim() ? doctorConclusion + "\n\n" + aiText : aiText);
      setIsDraft(true);
    } catch {
      // The mutation exposes its error to the conclusion panel.
    } finally {
      summarizingRef.current = false;
    }
  }

  // Warn on page leave
  useEffect(() => {
    if (!hasUnsaved) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasUnsaved]);

  const { data: appointment, isLoading: isLoadingAppointment, isError: isAppointmentError, refetch: refetchAppointment } = useQuery({
    queryKey: ["appointment", appointmentId, identity],
    queryFn: ({ signal }) => appointmentApi.getById(appointmentId!, signal),
    enabled: Boolean(appointmentId),
  });
  const { data: patientDetail, isLoading: isLoadingPatientDetail, isError: isPatientDetailError, refetch: refetchPatientDetail } = useQuery({
    queryKey: ["patientDetail", appointment?.patient_id, identity],
    queryFn: ({ signal }) => doctorApi.getPatientDetail(appointment!.patient_id, signal),
    enabled: Boolean(appointment?.patient_id),
  });
  const { data: roomSnapshot, isError: isRoomError, refetch } = useQuery({
    queryKey: ["video", "room", appointmentId, identity],
    queryFn: ({ signal }) => observeJoinWindow(() => videoApi.getRoomStatus(appointmentId!, signal)),
    refetchInterval: 4000,
    refetchIntervalInBackground: true,
    enabled: Boolean(appointmentId),
  });
  const roomStatus = roomSnapshot?.value;
  roomSnapshotRef.current = roomSnapshot ?? null;
  const sameRevision = appointment?.schedule_revision == null || roomStatus?.schedule_revision == null
    || appointment.schedule_revision === roomStatus.schedule_revision;
  joinAllowed.current = Boolean(appointment && roomStatus?.can_join && sameRevision
    && roomSnapshot !== rejectedSnapshot && !isAppointmentError && !isRoomError);
  useEffect(() => { if (!sameRevision) void refetchAppointment(); }, [sameRevision, refetchAppointment]);
  useJoinWindowRefresh(roomSnapshot, refetch, status === "idle" || status === "error");
  const [closedRooms, setClosedRooms] = useState<ReadonlySet<string>>(() => new Set());
  const closeRoomHistory = useCallback((roomName: string | null) => {
    if (roomName) setClosedRooms(rooms => rooms.has(roomName) ? rooms : new Set(rooms).add(roomName));
  }, []);
  const polledClosedRoom = !isRoomError && sameRevision && roomStatus?.call_state === "ended" ? roomStatus.room_name : null;
  useEffect(() => { closeRoomHistory(polledClosedRoom); }, [closeRoomHistory, polledClosedRoom]);
  const endCallAndCloseHistory = useCallback(async () => {
    const roomName = await endCall();
    if (alive.current) closeRoomHistory(roomName);
  }, [endCall, closeRoomHistory]);
  const historyCallId = !isRoomError && sameRevision && roomStatus?.call_state === "ongoing"
    && roomStatus.room_name && !closedRooms.has(roomStatus.room_name)
    ? roomStatus.history_access_call_id ?? null : null;
  const { data: medicalRecords, isLoading: isLoadingRecords, isError: isRecordsError, refetch: refetchRecords } = useCallMedicalRecords(appointment?.patient_id, appointmentId, historyCallId);
  const { data: clinicalContext, isLoading: isLoadingContext, isError: contextError, refetch: refetchContext } = useClinicalContext(appointmentId);

  const conclusionValidationError = exceedsDiagnosisLimit(doctorConclusion)
    ? DIAGNOSIS_LIMIT_MESSAGE + " Hãy rút gọn trước khi lưu." : undefined;
  const scribeInsertionDisabled = isSavingDiagnose || isSummarizing || confirmingSave || showA4 || isLoadingRecords || isRecordsError;
  const scribeSnapshot = liveScribe.view?.snapshot;
  const scribeDraft = scribeSnapshot?.draft;
  const handleScribeInsertAll = () => {
    if (!scribeDraft || scribeInsertionDisabled || hideBulkSuggestions) return;
    const next = appendLiveScribe(doctorConclusion, scribeDraft);
    if (next === doctorConclusion) return;
    if (exceedsDiagnosisLimit(next)) {
      notify({
        severity: "warn", summary: "Không thể chèn gợi ý",
        detail: DIAGNOSIS_LIMIT_MESSAGE + " Hãy rút gọn nội dung trước khi chèn.",
      });
      return;
    }
    handleDoctorConclusionChange(next);
  };

  useEffect(() => { if (status === "ended") refetch(); }, [status, refetch]);

  const { currentRecord: linkedRecord, currentContext, currentMeta, currentAiSummary } = resolveCallClinicalView(
    isRecordsError ? undefined : medicalRecords, appointmentId, appointment?.doctor_id, null,
    contextError ? undefined : clinicalContext,
  );
  const linkedRecordId = savedReportRecord && savedReportRecord.appointmentId === appointmentId
    ? savedReportRecord.id
    : linkedRecord?.doctor_id === appointment?.doctor_id ? linkedRecord?.id : undefined;
  const savedConclusion = linkedRecord?.doctor_id === appointment?.doctor_id ? linkedRecord?.doctor_diagnosis : undefined;

  useEffect(() => {
    if (!linkedRecordId || !savedConclusion?.trim() || loadedConclusionRecord.current === linkedRecordId ||
        conclusionEditRevision.current || isSavingDiagnose || confirmingSave || showA4) return;
    loadedConclusionRecord.current = linkedRecordId;
    initialConclusionRef.current = savedConclusion;
    setDoctorConclusion(savedConclusion);
    setHasUnsaved(false);
    setIsDraft(false);
    setIsSaved(true);
    if (appointment?.status === "completed") confirmedDiagnosis.current = savedConclusion.trim();
  }, [linkedRecordId, savedConclusion, appointment?.status, isSavingDiagnose, confirmingSave, showA4]);

  useEffect(() => {
    // Only the automatically managed text follows new snapshots. The revision
    // ref guards the interval between a clinician's edit and the next render.
    if (conclusionEditRevision.current || loadedConclusionRecord.current || savePending.current || summarizingRef.current ||
        scribeInsertionDisabled || conclusionDraft.pendingDraft || savedConclusion?.trim() ||
        !medicalRecords || appointment?.status !== "confirmed" || isAppointmentError ||
        !scribeSnapshot || scribeSnapshot.appointment_id !== appointmentId || scribeSnapshot.room_name !== liveScribe.roomName ||
        liveScribe.loadError || scribeSnapshot.storage_error || scribeSnapshot.status === "error") return;
    const text = appendLiveScribe("", scribeSnapshot.draft);
    if (exceedsDiagnosisLimit(text) || text === doctorConclusion) return;
    setDoctorConclusion(text);
    setHasUnsaved(Boolean(text));
    setIsDraft(Boolean(text));
    if (text) setHideBulkSuggestions(true);
  }, [appointment?.status, appointmentId, conclusionDraft.pendingDraft, doctorConclusion, isAppointmentError,
    liveScribe.loadError, liveScribe.roomName, medicalRecords, savedConclusion, scribeInsertionDisabled, scribeSnapshot]);

  // Save conclusion
  const handleSave = useCallback(async () => {
    if (savePending.current || isLoadingRecords || isRecordsError) return;
    const diagnosis = doctorConclusion.trim();
    if (!diagnosis) {
      setDiagnoseSaveError("Vui lòng nhập kết luận của bác sĩ trước khi hoàn tất ca.");
      return;
    }
    if (exceedsDiagnosisLimit(diagnosis)) return;
    savePending.current = true;
    setIsSavingDiagnose(true);
    setDiagnoseSaveError(null);
    const revision = useAuthStore.getState().revision;
    const owns = () => alive.current && useAuthStore.getState().user?.id === userId
      && useAuthStore.getState().user?.role === 'doctor' && useAuthStore.getState().revision === revision;
    const requireCurrent = () => { if (!owns()) throw new Error('Phiên làm việc đã thay đổi.'); };
    async function readSaved() {
      requireCurrent();
      const [records, latestAppointment] = await Promise.all([
        recordApi.listByPatient(appointment!.patient_id), appointmentApi.getById(appointmentId!),
      ]);
      requireCurrent();
      return latestAppointment.status === 'completed' ? records.find(r => r.appointment_id === appointmentId
        && r.doctor_id === userId && r.doctor_diagnosis?.trim() === diagnosis) : undefined;
    }
    try {
      requireCurrent();
      let reportRecordId = linkedRecordId;
      if (confirmedDiagnosis.current !== diagnosis) {
        // Sau timeout, đối soát trước khi ghi lại để không phát thông báo/kết quả trùng.
        let saved: { id: string } | undefined = uncertainDiagnosis.current ? await readSaved() : undefined;
        uncertainDiagnosis.current = null;
        if (!saved) {
          uncertainDiagnosis.current = diagnosis;
          try {
            saved = await doctorApi.diagnose({ appointment_id: appointmentId!, diagnosis, prescription: undefined });
          } catch (error) {
            requireCurrent();
            const status = (error as { response?: { status?: number } }).response?.status;
            if (status && status < 500) { uncertainDiagnosis.current = null; throw error; }
            saved = await readSaved();
            if (!saved) throw new Error('Chưa xác nhận được kết quả lưu. Nội dung được giữ lại; lần thử lại sẽ kiểm tra máy chủ trước khi lưu.');
          }
        }
        requireCurrent();
        if (!saved) throw new Error('Chưa xác nhận được bệnh án đã lưu. Vui lòng kiểm tra lại.');
        confirmedDiagnosis.current = diagnosis;
        uncertainDiagnosis.current = null;
        setSavedReportRecord({ appointmentId: appointmentId!, id: saved.id });
        reportRecordId = saved.id;
        loadedConclusionRecord.current = saved.id;
        initialConclusionRef.current = diagnosis;
        conclusionDraft.clear();
        setIsSaved(true); setIsDraft(false); setHasUnsaved(false);
        notify({ severity: 'success', summary: 'Đã lưu kết luận vào hồ sơ bệnh án' });
      }
      requireCurrent();
      // PDF failures never prevent the room-end operation. Both settle before
      // navigation; PDF retries never repeat diagnosis or room closure.
      const pdfWork = reportRecordId ? saveConsultationPdf(reportRecordId, appointmentId) : Promise.resolve(false);
      const [roomResult, pdfResult] = await Promise.allSettled([endCallAndCloseHistory(), pdfWork]);
      requireCurrent();
      if (roomResult.status === 'rejected') throw roomResult.reason;
      const pdfSaved = pdfResult.status === 'fulfilled' && pdfResult.value;
      requireCurrent();
      void queryClient.invalidateQueries({ queryKey: ['medical-records'] });
      void queryClient.invalidateQueries({ queryKey: ['appointment', appointmentId, identity] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'patient', appointment?.patient_id] });
      requireCurrent();
      refreshAppointmentViews(queryClient);
      notify({ severity: pdfSaved ? 'success' : 'warn', summary: pdfSaved ? 'Đã hoàn tất ca khám và lưu PDF' : 'Đã lưu kết luận, PDF chưa lưu',
        detail: pdfSaved ? 'Phiếu tư vấn đã lưu vào hồ sơ.' : 'Cuộc gọi đã kết thúc. Mở kết quả khám để thử lại riêng bước tạo PDF.' });
      navigate('/appointments?tab=completed&page=1', { replace: true });
    } catch (err) {
      if (owns()) setDiagnoseSaveError(confirmedDiagnosis.current === diagnosis
        ? 'Đã lưu kết luận, chưa kết thúc được cuộc gọi. Bấm Hoàn tất ca để thử lại bước kết thúc.'
        : err instanceof Error ? err.message : 'Không lưu được kết luận. Nội dung được giữ lại để thử lại.');
    } finally {
      savePending.current = false;
      if (owns()) setIsSavingDiagnose(false);
    }
  }, [appointmentId, appointment, doctorConclusion, queryClient, isLoadingRecords, isRecordsError, identity, userId, conclusionDraft, endCallAndCloseHistory, notify, navigate, linkedRecordId, saveConsultationPdf]);

  const clearConclusionDraft = conclusionDraft.clear;
  useEffect(() => {
    if (savedReportRecord?.appointmentId === appointmentId) clearConclusionDraft();
  }, [savedReportRecord, appointmentId, clearConclusionDraft]);

  return (
    <>
      <div data-reading-mode={readingMode} data-ai-summary={activeTab === "ai" && Boolean(scribeSnapshot)}
        className="doctor-call-workspace [&_button]:min-h-11 [&_button]:whitespace-normal">
        {pdfError && <Message severity="warn" text={pdfError} />}
        {isLoadingAppointment && <div className="shrink-0" role="status"><SkeletonCard /></div>}
        {isAppointmentError && <div className="shrink-0 space-y-2"><Message severity="error" text="Không tải được lịch hẹn." /><Button type="button" variant="outline" onClick={() => void refetchAppointment()}>Thử lại lịch hẹn</Button></div>}
        {isRoomError && <div className="shrink-0 space-y-2"><Message severity="error" text="Không tải được trạng thái phòng gọi." /><Button type="button" variant="outline" onClick={() => void refetch()}>Thử lại phòng gọi</Button></div>}
        <div className="doctor-call-columns">
          <section className="doctor-call-media" aria-label="Cuộc gọi video">
            <CallStage displayMode="consultation" readingMode={readingMode} onReadingModeChange={setReadingMode} onElapsedChange={setElapsedSeconds} status={status} errorMessage={errorMessage}
              otherRole="Bệnh nhân" peerLeft={peerLeft} canJoin={joinAllowed.current} joinWindow={roomStatus} joinBlockReason={roomStatus?.join_block_reason}
              permissionStatus={permissionStatus} requestPermissions={requestPermissions} join={join}
              localVideoRef={localVideoRef} remoteVideoRef={remoteVideoRef}
              isMicOn={isMicOn} isCamOn={isCamOn} toggleMic={toggleMic} toggleCam={toggleCam} endCall={endCallAndCloseHistory}
              onBack={async () => {
                if (savePending.current) return;
                if (hasUnsaved && !await confirm({ header: "Rời cuộc gọi", message: "Có thay đổi chưa lưu. Bạn có chắc muốn rời trang?", acceptLabel: "Rời trang", rejectLabel: "Ở lại" })) return;
                navigate("/appointments");
              }} />
          </section>
          <aside className="doctor-call-notes rounded-[var(--radius)] border border-border bg-card" aria-label="Hỗ trợ khám và kết luận">
            <ReportPanel activeTab={activeTab} setActiveTab={setActiveTab} segments={segments} gaps={gaps}
              medicalRecords={medicalRecords} isLoadingRecords={isLoadingRecords} isRecordsError={isRecordsError} historyCallId={historyCallId}
              onRetryRecords={() => void refetchRecords()}
              appointment={appointment} patientCard={<PatientAdminCard patient={patientDetail?.patient}
                isLoading={isLoadingAppointment || isLoadingPatientDetail} isError={isPatientDetailError}
                onRetry={() => void refetchPatientDetail()} />}
              currentMeta={currentMeta} currentAiSummary={currentAiSummary} clinicalContext={currentContext}
              isLoadingContext={isLoadingContext} contextError={contextError} onRetryContext={() => { void refetchContext(); }}
              isTranscriptActive={isTranscriptActive} isLoadingTranscript={isLoadingTranscript} isTranscriptError={isTranscriptError}
              onRetryTranscript={() => void refetchTranscript()}
              liveScribe={liveScribe.enabled ? <LiveScribeDraft key={liveScribe.roomName ?? "before-call"} controller={liveScribe}
                onInsertAll={handleScribeInsertAll} insertionDisabled={scribeInsertionDisabled} hideInsertAll={hideBulkSuggestions} /> : undefined}
              appointmentId={appointmentId!}
              callIndicator={<span className="rounded-full bg-primary-soft px-2 py-1 text-xs text-primary">{status === "connected" ? "Đang gọi" : status === "reconnecting" ? "Đang kết nối lại" : status === "ended" ? "Đã kết thúc" : "Chưa kết nối"} · {String(Math.floor(elapsedSeconds / 60)).padStart(2, "0")}:{String(elapsedSeconds % 60).padStart(2, "0")}</span>} />
            <ConclusionPanel mobileSheet finishAndReturn value={doctorConclusion} onChange={handleDoctorConclusionChange}
              loading={isLoadingRecords} loadError={isRecordsError ? "Không tải được kết luận của ca hiện tại." : null} onRetryLoad={() => void refetchRecords()}
              disabled={isSavingDiagnose || isLoadingRecords || isRecordsError}
              saveDisabled={isSavingDiagnose || isLoadingRecords || isRecordsError || isSummarizing || !doctorConclusion.trim() || Boolean(conclusionValidationError)}
              validationError={conclusionValidationError}
              saving={isSavingDiagnose} saved={isSaved} saveError={diagnoseSaveError} isAiDraft={isDraft}
              onSave={handleSave} onSaveConfirmingChange={setConfirmingSave} onPreview={() => setShowA4(true)}
              draftSavedAt={conclusionDraft.savedAt} draftError={conclusionDraft.error} onRetryDraft={conclusionDraft.retry}
              recovery={conclusionDraft.pendingDraft ? {
                timestamp: conclusionDraft.pendingDraft.timestamp,
                onRestore: () => {
                  const draft = conclusionDraft.restore();
                  if (!draft) return;
                  if (draft.autoFilled) setHideBulkSuggestions(true);
                  handleDoctorConclusionChange(draft.text);
                },
                onDiscard: conclusionDraft.clear,
              } : undefined}
              onSummarize={mode => { void handleSummarize(mode); }} summarizing={isSummarizing}
              hasTranscript={segments.length > 0} summarizeError={summarizeError?.message}
              onInsertAllSuggestions={liveScribe.enabled && !hideBulkSuggestions ? handleScribeInsertAll : undefined}
              insertAllSuggestionsDisabled={scribeInsertionDisabled || !scribeDraft || !hasLiveScribeContent(scribeDraft)} />
          </aside>
        </div>
      </div>

      {/* ConsultationReportA4Modal */}
      <ConsultationReportA4Modal
        isOpen={showA4}
        hideUnsavedPreviewNotice
        dataLoading={isLoadingRecords || isLoadingPatientDetail || isLoadingContext}
        dataError={isRecordsError || isPatientDetailError || contextError ? "Không tải được dữ liệu cho bản xem trước A4." : null}
        onRetryData={() => { void refetchRecords(); void refetchPatientDetail(); void refetchContext(); }}
        onClose={() => setShowA4(false)}
        patientInfo={{
          fullName: patientDetail?.patient?.full_name || "",
          dateOfBirth: patientDetail?.patient?.date_of_birth,
          gender: patientDetail?.patient?.gender,
          occupation: undefined,
          phoneNumber: patientDetail?.patient?.phone_number,
          address: patientDetail?.patient?.address,
          patientId: appointment?.patient_id,
        }}
        appointmentReason={appointment?.reason}
        appointmentId={appointmentId}
        scheduledAt={appointment?.scheduled_at}
        doctorConclusion={doctorConclusion}
        doctorName={appointment?.doctor_name}
        recordId={linkedRecordId}
      />
    </>
  );
}



export default function VideoCallPage() {
  const { identity } = useUI();
  const { appointmentId } = useParams<{ appointmentId: string }>();
  return <DoctorCall key={`${identity}:${appointmentId}`} />;
}
