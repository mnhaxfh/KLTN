import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createMedicalRecordApi, useAuthStore, type AppointmentOut } from "@app/api-client";
import { ConsultationReportView } from "@app/ui";
import { useMedicalRecordByAppointment, useMedicalRecordDetail } from "../../hooks/useMedicalRecords";
import { api } from "../../api";

const records = createMedicalRecordApi(api);
const baseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";
export interface AppointmentResultModalProps { open: boolean; onClose: () => void; appointment: AppointmentOut }
export function AppointmentResultModal({ open, onClose, appointment }: AppointmentResultModalProps) {
  const userId = useAuthStore(state => state.user?.id);
  const client = useQueryClient();
  const lookup = useMedicalRecordByAppointment(open ? appointment.id : null, appointment.doctor_id);
  const detail = useMedicalRecordDetail(open ? lookup.data?.id || "" : "");
  const { refetch } = lookup;
  useEffect(() => { if (open) void refetch(); }, [open, appointment.id, refetch]);
  const record = detail.data;
  const matching = record?.appointment_id === appointment.id && record?.doctor_id === appointment.doctor_id;
  const legacyPdf = record?.pdf_status === "legacy_ready";
  const pdfUrl = matching && (record?.pdf_status === "ready" || legacyPdf) && record?.pdf_url
    ? records.getPdfServeUrl(baseUrl, record.id, record.pdf_source_version) : undefined;
  return <ConsultationReportView open={open} onClose={onClose} apiBaseUrl={baseUrl}
    source={matching ? record?.report_source : undefined} pdfUrl={pdfUrl} legacyPdf={legacyPdf}
    loading={lookup.isLoading || (!!lookup.data && detail.isLoading)}
    error={lookup.isError || detail.isError ? "Không tải được kết quả khám. Vui lòng thử lại."
      : record && !matching ? "Bệnh án không thuộc lịch hẹn hiện tại. Vui lòng tải lại phiếu." : null}
    onRetry={() => { void lookup.refetch(); void detail.refetch(); }}
    onRefreshRecord={async signal => {
      if (!record) return null;
      const fresh = await records.getById(record.id, { signal });
      signal.throwIfAborted();
      if (fresh.id !== record.id || fresh.appointment_id !== appointment.id || fresh.doctor_id !== appointment.doctor_id) return null;
      client.setQueryData(["medical-records", record.id, userId], fresh);
      return fresh.report_source;
    }} />;
}
