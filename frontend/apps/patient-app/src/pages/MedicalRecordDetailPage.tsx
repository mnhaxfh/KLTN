// apps/patient-app/src/pages/MedicalRecordDetailPage.tsx
import { useParams } from "react-router-dom";
import { useMedicalRecordDetail } from "../hooks/useMedicalRecords";

export default function MedicalRecordDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: record, isLoading, error } = useMedicalRecordDetail(id!);

  if (isLoading) return <div className="p-6">Đang tải...</div>;
  if (error) return <div className="p-6 text-red-500">Không thể xem bệnh án này.</div>;

  return (
    <div className="max-w-xl mx-auto mt-8 space-y-4">
      <h1 className="text-xl font-semibold">
        Bệnh án ngày {new Date(record!.created_at).toLocaleDateString("vi-VN")}
      </h1>

      <div className="border rounded p-4 space-y-1">
        <p className="text-xs uppercase text-gray-400">Nhận định sơ bộ từ AI</p>
        <p>{record!.ai_diagnosis_text ?? "—"}</p>
      </div>

      <div className="border rounded p-4 space-y-1">
        <p className="text-xs uppercase text-gray-400">Kết luận chính thức từ bác sĩ</p>
        {record!.doctor_diagnosis ? (
          <>
            <p>{record!.doctor_diagnosis}</p>
            {record!.prescription && (
              <p className="text-sm text-gray-600 mt-2">
                <span className="font-medium">Đơn thuốc:</span> {record!.prescription}
              </p>
            )}
          </>
        ) : (
          <p className="text-yellow-600">Đang chờ bác sĩ xác nhận.</p>
        )}
      </div>
    </div>
  );
}