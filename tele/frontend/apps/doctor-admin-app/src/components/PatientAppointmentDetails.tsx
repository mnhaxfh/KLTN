import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createMedicalRecordApi, type DoctorPatientAppointment, type DoctorPatientRecord } from "@app/api-client";
import { AuthenticatedImage, Badge, Button, Card, CardContent, Message, SkeletonCard, formatVietnamAppointmentDateTime, useUI } from "@app/ui";
import { api } from "../api";
import { availableToothImages } from "../lib/toothImages";
import ReadOnlyAppointmentReport from "./ReadOnlyAppointmentReport";

const recordsApi = createMedicalRecordApi(api);
const baseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export default function PatientAppointmentDetails({ appointment, records }: {
  appointment: DoctorPatientAppointment;
  records: readonly DoctorPatientRecord[];
}) {
  const { identity } = useUI();
  const [showReport, setShowReport] = useState(false);
  const matchesAppointment = (record: { appointment_id?: string | null; patient_id: string; doctor_id?: string | null }) =>
    record.appointment_id === appointment.id && record.patient_id === appointment.patient_id &&
    (record.doctor_id == null || record.doctor_id === appointment.doctor_id);
  const candidates = records.filter(matchesAppointment);
  const resultId = candidates.find(record => record.doctor_id === appointment.doctor_id &&
    (record.doctor_diagnosis?.trim() || record.prescription?.trim() || record.pdf_url))?.id;
  const aiId = candidates.find(record => record.ai_diagnosis_text?.trim() ||
    availableToothImages(record.ai_result_metadata).length > 0)?.id;
  const recordIds = [...new Set([resultId, aiId].filter((id): id is string => !!id))];
  const detail = useQuery({
    queryKey: ["medical-records", "patient-profile-appointment", identity, appointment.patient_id, appointment.id, appointment.doctor_id, resultId, aiId],
    enabled: recordIds.length > 0,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => Promise.all(recordIds.map(async id => {
      const record = await recordsApi.getById(id, { signal });
      signal.throwIfAborted();
      if (record.id !== id || !matchesAppointment(record) || record.access_scope === "call_history" ||
          (id === resultId && record.doctor_id !== appointment.doctor_id)) {
        throw new Error("Không xác minh được bệnh án của lịch khám.");
      }
      return record;
    })),
  });
  const saved = detail.isError ? undefined : detail.data;
  const result = saved?.find(record => record.id === resultId);
  const ai = saved?.find(record => record.id === aiId);
  const images = availableToothImages(ai?.ai_result_metadata);
  const aiSummary = ai?.ai_diagnosis_text?.trim();
  const conclusion = result?.doctor_diagnosis?.trim();
  const prescription = result?.prescription?.trim();
  const completed = appointment.status === "completed";

  return <div className="space-y-3">
    <Card>
      <CardContent className="space-y-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <time dateTime={appointment.scheduled_at} className="font-semibold">{formatVietnamAppointmentDateTime(appointment.scheduled_at)}</time>
          <Badge variant={completed ? "success" : "info"}>{completed ? "Hoàn thành" : "Đã xác nhận"}</Badge>
        </div>
        {appointment.reason?.trim() && <p className="whitespace-pre-wrap break-words text-sm">
          <span className="text-muted-foreground">Lý do khám </span>{appointment.reason.trim()}
        </p>}
      </CardContent>
    </Card>
    {detail.isLoading ? <div aria-busy="true" aria-label="Đang tải bệnh án của ca hiện tại"><SkeletonCard /></div>
      : detail.isError ? <div className="space-y-2">
        <Message severity="error" text="Không tải được bệnh án của ca hiện tại." />
        <Button type="button" variant="outline" onClick={() => void detail.refetch()}>Thử lại bệnh án</Button>
      </div>
        : !conclusion && !prescription && !aiSummary && !images.length && !result ? (
          <p role="status" className="text-sm text-muted-foreground">Ca khám này chưa có thông tin lâm sàng đã lưu.</p>
        ) : <>
          {(aiSummary || images.length > 0) && <Card>
            <CardContent className="space-y-2 p-4">
              <h2 className="font-semibold">Kết quả AI đã lưu</h2>
              {aiSummary && <p className="whitespace-pre-wrap break-words text-sm">{aiSummary}</p>}
              {images.length > 0 && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {images.map((image, index) => <AuthenticatedImage key={image.annotated_url + index}
                  apiBaseUrl={baseUrl} src={image.annotated_url} alt={`Ảnh AI của ca khám ${index + 1}`}
                  className="aspect-[4/3] w-full rounded-[var(--radius)] border border-border object-contain" />)}
              </div>}
            </CardContent>
          </Card>}
          {result && <Card>
            <CardContent className="space-y-3 p-4">
              <h2 className="font-semibold">Kết quả bác sĩ đã lưu</h2>
              {conclusion && <div>
                <h3 className="text-sm font-medium">Kết luận</h3>
                <p className="whitespace-pre-wrap break-words text-sm">{conclusion}</p>
              </div>}
              {prescription && <div>
                <h3 className="text-sm font-medium">Đơn thuốc / Lời dặn</h3>
                <p className="whitespace-pre-wrap break-words text-sm">{prescription}</p>
              </div>}
              <Button type="button" variant="outline" onClick={() => setShowReport(true)}>Xem kết quả</Button>
            </CardContent>
          </Card>}
        </>}
    {result && showReport && <ReadOnlyAppointmentReport patientId={appointment.patient_id}
      row={{ appointment_id: appointment.id, doctor_id: appointment.doctor_id, record_id: result.id }}
      onClose={() => setShowReport(false)} />}
  </div>;
}
