// apps/patient-app/src/pages/DashboardPage.tsx
import { Link } from "react-router-dom";
import { usePatientDashboard } from "../hooks/usePatient";

export default function DashboardPage() {
  const { data, isLoading } = usePatientDashboard();

  if (isLoading) return <div>Đang tải...</div>;
  if (!data) return null;

  return (
    <div className="max-w-2xl mx-auto mt-10 space-y-6">
      <div className="grid grid-cols-2 gap-4">
        <div className="border rounded p-4">
          <p className="text-gray-500 text-sm">Số lần khám</p>
          <p className="text-2xl font-semibold">{data.total_visits}</p>
        </div>
      </div>

      <section>
        <h2 className="font-semibold mb-2">Lịch sắp tới</h2>
        {data.upcoming_appointments.length === 0 ? (
          <p className="text-gray-500">Chưa có lịch hẹn nào sắp tới.</p>
        ) : (
          <ul className="space-y-2">
            {data.upcoming_appointments.map((a) => (
              <li key={a.id} className="border rounded p-3">
                <p className="font-medium">{a.doctor_name}</p>
                <p className="text-sm text-gray-500">
                  {new Date(a.scheduled_at).toLocaleString("vi-VN")} — {a.status}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.latest_ai_result && (
        <section className="border rounded p-4 bg-blue-50">
          <h2 className="font-semibold mb-1">Kết quả AI gần nhất</h2>
          <p className="text-sm">{data.latest_ai_result.ai_diagnosis_text}</p>
          <Link
            to={`/medical-records/${data.latest_ai_result.medical_record_id}`}
            className="text-blue-600 text-sm underline"
          >
            Xem chi tiết
          </Link>
        </section>
      )}

      {data.latest_prescription && (
        <section className="border rounded p-4 bg-green-50">
          <h2 className="font-semibold mb-1">Đơn thuốc gần nhất</h2>
          <p className="text-sm">{data.latest_prescription.prescription}</p>
        </section>
      )}
    </div>
  );
}