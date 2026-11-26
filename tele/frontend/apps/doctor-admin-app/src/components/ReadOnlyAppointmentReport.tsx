import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createMedicalRecordApi, type CompletedAppointmentHistoryOut } from "@app/api-client";
import { ConsultationReportView, useUI } from "@app/ui";
import { api } from "../api";

const records = createMedicalRecordApi(api);
const baseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export default function ReadOnlyAppointmentReport({ row, patientId, appointmentId = row.appointment_id, callId = null, onClose }: {
  row: Pick<CompletedAppointmentHistoryOut, "appointment_id" | "doctor_id"> & { record_id: string };
  patientId: string;
  appointmentId?: string;
  callId?: string | null;
  onClose: () => void;
}) {
  const { identity } = useUI();
  const queryClient = useQueryClient();
  const queryKey = ["medical-records", "read-only-appointment-result", identity, patientId, appointmentId, callId,
    row.appointment_id, row.doctor_id, row.record_id] as const;
  const readRecord = async (signal: AbortSignal) => {
    const record = await records.getById(row.record_id, { signal });
    signal.throwIfAborted();
    if (record.id !== row.record_id || record.appointment_id !== row.appointment_id ||
        record.patient_id !== patientId || record.doctor_id !== row.doctor_id ||
        (record.report_source && record.report_source.snapshot.recordId !== record.id) ||
        (record.access_scope === "call_history" && (!callId || record.access_call_id !== callId))) {
      throw new Error("Không xác minh được bệnh án của lịch khám.");
    }
    return record;
  };
  const report = useQuery({
    queryKey,
    queryFn: ({ signal }) => readRecord(signal),
    gcTime: 0,
    retry: false,
  });
  const record = report.isError ? undefined : report.data;
  const legacyPdf = record?.pdf_status === "legacy_ready";
  const pdfUrl = (record?.pdf_status === "ready" || legacyPdf) && record?.pdf_url
    ? records.getPdfServeUrl(baseUrl, record.id, record.pdf_source_version) : undefined;
  return <ConsultationReportView open onClose={onClose} apiBaseUrl={baseUrl}
    source={record?.report_source} pdfUrl={pdfUrl} legacyPdf={legacyPdf}
    loading={report.isLoading}
    error={report.isError ? "Không tải được kết quả khám. Vui lòng thử lại." : null}
    onRetry={() => void report.refetch()}
    onRefreshRecord={async signal => {
      const fresh = await readRecord(signal);
      signal.throwIfAborted();
      queryClient.setQueryData(queryKey, fresh);
      return fresh.report_source;
    }} />;
}
