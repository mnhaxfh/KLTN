import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createMedicalRecordApi, useAuthStore, type AppointmentOut } from "@app/api-client";
import { ConsultationReportView } from "@app/ui";
import { useMedicalRecordByAppointment } from "../../hooks/useMedicalRecordByAppointment";
import { useMedicalRecordDetail } from "../../hooks/useMedicalRecords";
import { ensureConsultationPdf } from "../../lib/consultationPdf";
import { api } from "../../api";

const medicalRecordApi = createMedicalRecordApi(api);
const baseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";
export function MedicalRecordModal({ appointment, onClose }: { appointment: AppointmentOut | null; onClose: () => void }) {
  const lookup = useMedicalRecordByAppointment(appointment?.id ?? null, appointment?.patient_id ?? null, appointment?.doctor_id);
  const detail = useMedicalRecordDetail(lookup.data?.id || "", !!appointment);
  const record = detail.data;
  const user = useAuthStore(state => state.user);
  const revision = useAuthStore(state => state.revision);
  const client = useQueryClient();
  const current = useRef("");
  const key = JSON.stringify([appointment?.id, record?.id, user?.id, revision]);
  current.current = key;
  useEffect(() => () => { current.current = ""; }, []);
  const { refetch } = lookup;
  const appointmentId = appointment?.id;
  useEffect(() => { if (appointmentId) void refetch(); }, [appointmentId, refetch]);
  const matching = record?.appointment_id === appointment?.id && record?.doctor_id === appointment?.doctor_id;
  const legacyPdf = record?.pdf_status === "legacy_ready";
  const pdfUrl = matching && (record?.pdf_status === "ready" || legacyPdf) && record?.pdf_url
    ? medicalRecordApi.getPdfServeUrl(baseUrl, record.id, record.pdf_source_version) : undefined;
  async function save() {
    if (!record || !appointment) return;
    const bound = key;
    let saved;
    try { saved = await ensureConsultationPdf(record.id, { appointmentId: appointment.id, isCurrent: () => current.current === bound }); }
    catch (error) { if (current.current === bound) void detail.refetch(); throw error; }
    if (current.current !== bound) return;
    client.setQueryData(["medical-records", saved.id, user?.id], saved);
    void client.invalidateQueries({ queryKey: ["medical-record-by-appointment"] });
  }
  return <ConsultationReportView open={!!appointment} onClose={onClose} apiBaseUrl={baseUrl}
    source={matching ? record?.report_source : undefined} pdfUrl={pdfUrl} legacyPdf={legacyPdf}
    loading={lookup.isLoading || (!!lookup.data && detail.isLoading)}
    error={lookup.isError || detail.isError ? "Không tải được kết quả khám. Vui lòng thử lại."
      : record && !matching ? "Bệnh án không thuộc lịch hẹn hiện tại. Vui lòng tải lại phiếu." : null}
    onRetry={() => { void lookup.refetch(); void detail.refetch(); }}
    onRefreshRecord={async signal => {
      if (!record || !appointment) return null;
      const fresh = await medicalRecordApi.getById(record.id, { signal });
      signal.throwIfAborted();
      if (fresh.id !== record.id || fresh.appointment_id !== appointment.id || fresh.doctor_id !== appointment.doctor_id) return null;
      client.setQueryData(["medical-records", record.id, user?.id], fresh);
      return fresh.report_source;
    }}
    onSave={matching && record?.doctor_id === user?.id && user?.role === "doctor" ? save : undefined} />;
}
