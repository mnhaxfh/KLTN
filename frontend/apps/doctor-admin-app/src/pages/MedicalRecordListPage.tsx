// apps/doctor-admin-app/src/pages/MedicalRecordListPage.tsx
// Giống hệt bản Patient App (mục 9.4) — chỉ đổi hiển thị tên bệnh nhân thay vì "Bệnh án của tôi"
import { Link } from "react-router-dom";
import { useMedicalRecords } from "../hooks/useMedicalRecords";

export default function MedicalRecordListPage() {
  const { data: records, isLoading } = useMedicalRecords();

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-2xl mx-auto mt-8 space-y-3">
      <h1 className="text-xl font-semibold">Bệnh án tôi phụ trách</h1>
      {records?.length === 0 && <p className="text-gray-500">Chưa có bệnh án nào.</p>}
      {records?.map((r) => (
        <Link key={r.id} to={`/medical-records/${r.id}`} className="block border rounded p-4 hover:bg-gray-50">
          <p className="text-sm text-gray-400">{new Date(r.created_at).toLocaleDateString("vi-VN")}</p>
          <p className="mt-1">
            {r.doctor_diagnosis ?? <span className="text-yellow-600">Chưa kết luận</span>}
          </p>
        </Link>
      ))}
    </div>
  );
}