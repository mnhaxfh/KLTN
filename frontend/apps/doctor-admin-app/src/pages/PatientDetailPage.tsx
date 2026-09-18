// apps/doctor-admin-app/src/pages/PatientDetailPage.tsx
import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { usePatientDetail, useDiagnose } from "../hooks/useDoctor";
import type { components } from "@app/types/api";

type AppointmentOut = components["schemas"]["AppointmentOut"];
type MedicalRecordSummaryOut = components["schemas"]["MedicalRecordSummaryOut"];

export default function PatientDetailPage() {
  const { patientId } = useParams<{ patientId: string }>();
  const { data, isLoading, error } = usePatientDetail(patientId!);
  const diagnose = useDiagnose();

  const [appointmentId, setAppointmentId] = useState("");
  const [diagnosisText, setDiagnosisText] = useState("");
  const [prescription, setPrescription] = useState("");

  if (isLoading) return <div className="p-6">Đang tải hồ sơ...</div>;
  if (error) return <div className="p-6 text-red-500">Không có quyền xem hồ sơ bệnh nhân này (chưa từng có lịch hẹn).</div>;

  const confirmedAppointments: AppointmentOut[] = (
    data!.appointment_history as unknown as AppointmentOut[]
  ).filter((a: AppointmentOut) => a.status === "confirmed");

  const handleDiagnose = () => {
    if (!appointmentId || !diagnosisText) return;
    diagnose.mutate({
      appointment_id: appointmentId,
      diagnosis: diagnosisText,
      prescription: prescription || undefined,
    });
  };

  return (
    <div className="max-w-2xl mx-auto mt-8 space-y-6">
      {/* Thông tin bệnh nhân */}
      <div>
        <h1 className="text-xl font-semibold">{data!.patient.full_name}</h1>
        <p className="text-sm text-gray-500">
          {data!.patient.date_of_birth} · {data!.patient.gender} · Nhóm máu{" "}
          {data!.patient.blood_type ?? "?"}
        </p>
        {data!.patient.medical_history && (
          <p className="text-sm text-gray-600 mt-1">Tiền sử: {data!.patient.medical_history}</p>
        )}
      </div>

      {/* Danh sách bệnh án */}
      <div>
        <h2 className="font-medium mb-2">Bệnh án ({data!.medical_records.length})</h2>
        <div className="space-y-2">
          {data!.medical_records.map((r: MedicalRecordSummaryOut) => {
              const meta = r.ai_result_metadata as Record<string, unknown> | null | undefined;
              const isDentAI = meta?.source === "dentai";
              return (
                <Link
                  key={r.id}
                  to={`/medical-records/${r.id}`}
                  className="block border rounded-lg p-3 text-sm hover:bg-gray-50 transition-colors"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs text-gray-400">
                      {new Date(r.created_at).toLocaleDateString("vi-VN")}
                    </span>
                    {isDentAI && (
                      <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                        🦷 dentAI
                      </span>
                    )}
                  </div>
                  <p className="text-gray-500">AI: {r.ai_diagnosis_text ?? "—"}</p>
                  <p className="mt-1">
                    Bác sĩ:{" "}
                    {r.doctor_diagnosis ? (
                      r.doctor_diagnosis
                    ) : (
                      <span className="text-yellow-600">Chưa có chẩn đoán chính thức</span>
                    )}
                  </p>
                </Link>
              );
            }
          )}
        </div>
      </div>

      {/* Form nhập chẩn đoán */}
      {confirmedAppointments.length > 0 && (
        <div className="border-t pt-4 space-y-2">
          <h2 className="font-medium">Nhập chẩn đoán chính thức</h2>

          <select
            value={appointmentId}
            onChange={(e) => setAppointmentId(e.target.value)}
            className="w-full border rounded p-2"
          >
            <option value="">-- Chọn lịch hẹn đã xác nhận --</option>
            {confirmedAppointments.map((a: AppointmentOut) => (
              <option key={a.id} value={a.id}>
                {new Date(a.scheduled_at).toLocaleString("vi-VN")}
              </option>
            ))}
          </select>

          <textarea
            value={diagnosisText}
            onChange={(e) => setDiagnosisText(e.target.value)}
            placeholder="Chẩn đoán..."
            className="w-full border rounded p-2"
            rows={3}
          />
          <textarea
            value={prescription}
            onChange={(e) => setPrescription(e.target.value)}
            placeholder="Đơn thuốc (tuỳ chọn)..."
            className="w-full border rounded p-2"
            rows={2}
          />

          {diagnose.isError && (
            <p className="text-red-500 text-sm">
              Không lưu được — lịch hẹn có thể đã được chẩn đoán trước đó (chỉ chấp nhận
              appointment đang `confirmed`).
            </p>
          )}

          <button
            onClick={handleDiagnose}
            disabled={!appointmentId || !diagnosisText || diagnose.isPending}
            className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50"
          >
            {diagnose.isPending ? "Đang lưu..." : "Lưu chẩn đoán"}
          </button>
        </div>
      )}
    </div>
  );
}