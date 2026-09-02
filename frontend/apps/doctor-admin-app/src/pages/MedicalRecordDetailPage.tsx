// apps/doctor-admin-app/src/pages/MedicalRecordDetailPage.tsx
import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { useMedicalRecordDetail, useUpdateMedicalRecord } from "../hooks/useMedicalRecords";

export default function MedicalRecordDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: record, isLoading, error } = useMedicalRecordDetail(id!);
  const update = useUpdateMedicalRecord(id!);

  const [diagnosis, setDiagnosis] = useState("");
  const [prescription, setPrescription] = useState("");

  // Nạp giá trị hiện có vào form khi tải xong — chỉ 1 lần lúc record về, tránh ghi đè lúc đang gõ dở
  useEffect(() => {
    if (record) {
      setDiagnosis(record.doctor_diagnosis ?? "");
      setPrescription(record.prescription ?? "");
    }
  }, [record?.id]);

  if (isLoading) return <div className="p-6">Đang tải...</div>;
  if (error) return <div className="p-6 text-red-500">Không có quyền xem/sửa bệnh án này.</div>;

  const canSave = diagnosis.trim().length > 0 || prescription.trim().length > 0;

  return (
    <div className="max-w-xl mx-auto mt-8 space-y-4">
      <h1 className="text-xl font-semibold">
        Bệnh án ngày {new Date(record!.created_at).toLocaleDateString("vi-VN")}
      </h1>

      <div className="border rounded p-4 space-y-1 bg-gray-50">
        <p className="text-xs uppercase text-gray-400">Nhận định AI (chỉ đọc — không sửa được)</p>
        <p className="text-sm">{record!.ai_diagnosis_text ?? "—"}</p>
        {record!.ai_result_metadata?.confidence != null && (
          <p className="text-xs text-gray-400">
            Độ tin cậy AI: {Math.round(record!.ai_result_metadata.confidence * 100)}%
          </p>
        )}
      </div>

      <div className="space-y-2">
        <label className="text-sm text-gray-600">Chẩn đoán chính thức</label>
        <textarea
          value={diagnosis}
          onChange={(e) => setDiagnosis(e.target.value)}
          rows={3}
          className="w-full border rounded p-2"
        />

        <label className="text-sm text-gray-600">Đơn thuốc</label>
        <textarea
          value={prescription}
          onChange={(e) => setPrescription(e.target.value)}
          rows={2}
          className="w-full border rounded p-2"
        />

        {update.isError && (
          <p className="text-red-500 text-sm">
            Không lưu được — cần ít nhất 1 trong 2 trường có nội dung, hoặc bạn không phải bác sĩ phụ trách.
          </p>
        )}
        {update.isSuccess && <p className="text-green-600 text-sm">Đã lưu.</p>}

        <button
          onClick={() => update.mutate({ doctor_diagnosis: diagnosis, prescription })}
          disabled={!canSave || update.isPending}
          className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50"
        >
          {update.isPending ? "Đang lưu..." : "Lưu thay đổi"}
        </button>
      </div>
    </div>
  );
}