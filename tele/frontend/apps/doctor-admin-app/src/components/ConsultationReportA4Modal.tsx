import { useEffect, useRef } from "react";
import { createMedicalRecordApi, useAuthStore } from "@app/api-client";
import { ConsultationReportView, type ReportSnapshot } from "@app/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMedicalRecordDetail } from "../hooks/useMedicalRecords";
import { ensureConsultationPdf } from "../lib/consultationPdf";
import { api } from "../api";

interface Props {
  isOpen: boolean;
  hideUnsavedPreviewNotice?: boolean;
  onClose: () => void;
  patientInfo: { fullName: string; dateOfBirth?: string | null; gender?: string | null;
    occupation?: string | null; phoneNumber?: string | null; address?: string | null; patientId?: string };
  appointmentReason?: string | null;
  appointmentId?: string;
  scheduledAt?: string | null;
  doctorConclusion: string;
  doctorName?: string | null;
  recordId?: string;
  onPdfSaved?: (url: string) => void;
  pdfUrl?: string;
  viewOnly?: boolean;
  dataLoading?: boolean;
  dataError?: string | null;
  onRetryData?: () => void;
}

const pdfApi = createMedicalRecordApi(api);
const baseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";

/** Compatibility container: no separate paper or export implementation. */
export default function ConsultationReportA4Modal(props: Props) {
  const identity = useAuthStore(state => state.user?.id);
  const revision = useAuthStore(state => state.revision);
  const sourceQuery = useMedicalRecordDetail(props.recordId || "", props.isOpen);
  const client = useQueryClient();
  const current = useRef("");
  const key = JSON.stringify([props.isOpen, props.recordId, identity, revision, props.doctorConclusion]);
  current.current = key;
  useEffect(() => () => { current.current = ""; }, []);
  const record = sourceQuery.data;
  const mismatch = !!record && (record.id !== props.recordId || (!!props.appointmentId && record.appointment_id !== props.appointmentId));
  const source = mismatch ? undefined : record?.report_source;
  const dirty = !props.recordId || (!!source && source.snapshot.doctorConclusion.trim() !== props.doctorConclusion.trim());
  const preview: ReportSnapshot | undefined = dirty ? source ? {
    ...source.snapshot, doctorConclusion: props.doctorConclusion,
  } : {
    recordId: props.recordId || "", patientInfo: { ...props.patientInfo, patientId: props.patientInfo.patientId || "" },
    appointmentReason: props.appointmentReason, appointmentId: props.appointmentId, scheduledAt: props.scheduledAt,
    reportDate: props.scheduledAt, doctorConclusion: props.doctorConclusion, doctorName: props.doctorName,
  } : undefined;
  const owner = useAuthStore(state => state.user?.role === "doctor" && state.user.id === record?.doctor_id);
  const legacyPdf = record?.pdf_status === "legacy_ready";
  const pdfUrl = !mismatch && !dirty && (record?.pdf_status === "ready" || legacyPdf) && record?.pdf_url
    ? pdfApi.getPdfServeUrl(baseUrl, record.id, record.pdf_source_version)
    : !record && props.viewOnly ? props.pdfUrl : undefined;
  async function save() {
    if (!props.recordId) return;
    const bound = key;
    let saved;
    try { saved = await ensureConsultationPdf(props.recordId, { appointmentId: props.appointmentId, isCurrent: () => current.current === bound && props.isOpen }); }
    catch (error) { if (current.current === bound) void sourceQuery.refetch(); throw error; }
    if (current.current !== bound) return;
    client.setQueryData(["medical-records", saved.id, identity], saved);
    void client.invalidateQueries({ queryKey: ["medical-records"] });
    void client.invalidateQueries({ queryKey: ["medical-record-by-appointment"] });
    props.onPdfSaved?.(saved.pdf_url!);
  }
  return <ConsultationReportView open={props.isOpen} onClose={props.onClose} source={source} preview={preview} pdfUrl={pdfUrl} legacyPdf={legacyPdf}
    hideUnsavedPreviewNotice={props.hideUnsavedPreviewNotice}
    apiBaseUrl={baseUrl} loading={props.recordId ? sourceQuery.isLoading : props.dataLoading}
    error={mismatch ? "Bệnh án không thuộc lịch hẹn hiện tại. Vui lòng tải lại phiếu." : sourceQuery.isError ? "Không tải được nguồn phiếu. Vui lòng thử lại." : !source ? props.dataError : null}
    onRetry={() => { props.onRetryData?.(); void sourceQuery.refetch(); }}
    onRefreshRecord={async signal => {
      if (!props.recordId) return null;
      const fresh = await pdfApi.getById(props.recordId, { signal });
      signal.throwIfAborted();
      if (fresh.id !== props.recordId || (props.appointmentId && fresh.appointment_id !== props.appointmentId)
        || (record && fresh.doctor_id !== record.doctor_id)) return null;
      client.setQueryData(["medical-records", props.recordId, identity], fresh);
      return fresh.report_source;
    }}
    onSave={owner && !mismatch && !props.viewOnly && !dirty ? save : undefined} />;
}
