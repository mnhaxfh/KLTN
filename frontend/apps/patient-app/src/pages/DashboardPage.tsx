// apps/patient-app/src/pages/DashboardPage.tsx
import { Link } from "react-router-dom";
import { usePatientDashboard } from "../hooks/usePatient";
import { useCancelAppointment } from "../hooks/useAppointments";

const STATUS_CONFIG: Record<string, { label: string; badge: string }> = {
  pending: { label: "Chờ xác nhận", badge: "bg-amber-100 text-amber-800" },
  confirmed: { label: "Đã xác nhận", badge: "bg-emerald-100 text-emerald-800" },
  completed: { label: "Đã hoàn thành", badge: "bg-gray-100 text-gray-700" },
  cancelled: { label: "Đã huỷ", badge: "bg-rose-100 text-rose-700" },
};

export default function DashboardPage() {
  const { data, isLoading } = usePatientDashboard();
  const cancel = useCancelAppointment();

  if (isLoading) {
    return <div className="p-8 text-center text-gray-500">Đang tải dữ liệu bệnh nhân...</div>;
  }
  if (!data) return null;

  return (
    <div className="space-y-8">
      {/* Banner Thao tác nhanh */}
      <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-2xl p-6 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Chào mừng bạn trở lại! 👋</h1>
          <p className="text-blue-100 text-sm mt-1">
            Đặt lịch khám trực tuyến, chat với trợ lý AI y tế hoặc xem lại lịch khám của bạn.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/book"
            className="bg-white text-blue-700 hover:bg-blue-50 font-semibold px-4 py-2 rounded-xl text-sm shadow transition-colors flex items-center gap-1.5"
          >
            ➕ Đặt lịch khám mới
          </Link>
          <Link
            to="/chat"
            className="bg-blue-500/40 hover:bg-blue-500/60 text-white font-medium px-4 py-2 rounded-xl text-sm backdrop-blur transition-colors"
          >
            💬 Chat với AI
          </Link>
        </div>
      </div>

      {/* Overview Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border rounded-xl p-5 shadow-sm">
          <p className="text-gray-500 text-xs uppercase font-medium tracking-wider">Tổng số lần khám</p>
          <p className="text-3xl font-extrabold text-blue-600 mt-1">{data.total_visits}</p>
        </div>
        <div className="bg-white border rounded-xl p-5 shadow-sm">
          <p className="text-gray-500 text-xs uppercase font-medium tracking-wider">Lịch hẹn sắp tới</p>
          <p className="text-3xl font-extrabold text-emerald-600 mt-1">{data.upcoming_appointments.length}</p>
        </div>
        <div className="bg-white border rounded-xl p-5 shadow-sm flex flex-col justify-between">
          <p className="text-gray-500 text-xs uppercase font-medium tracking-wider">Thao tác</p>
          <Link to="/appointments" className="text-blue-600 hover:underline text-sm font-semibold mt-2">
            Xem toàn bộ lịch sử khám →
          </Link>
        </div>
      </div>

      {/* Lịch hẹn sắp tới Section */}
      <section className="bg-white border rounded-xl p-6 shadow-sm space-y-4">
        <div className="flex justify-between items-center pb-3 border-b">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            📅 Lịch khám sắp tới
          </h2>
          <Link to="/appointments" className="text-sm text-blue-600 hover:underline font-medium">
            Xem tất cả ({data.upcoming_appointments.length})
          </Link>
        </div>

        {data.upcoming_appointments.length === 0 ? (
          <div className="text-center py-8 space-y-3">
            <p className="text-gray-500">Bạn chưa có lịch hẹn nào sắp tới.</p>
            <Link
              to="/book"
              className="inline-block bg-blue-50 text-blue-600 hover:bg-blue-100 font-medium px-4 py-2 rounded-lg text-sm transition-colors"
            >
              Đặt lịch khám ngay
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {data.upcoming_appointments.map((a) => {
              const statusInfo = STATUS_CONFIG[a.status] ?? { label: a.status, badge: "bg-gray-100 text-gray-700" };
              return (
                <div
                  key={a.id}
                  className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/80 px-3 rounded-lg transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-gray-900 text-base">
                        👨‍⚕️ {a.doctor_name}
                      </span>
                      <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${statusInfo.badge}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                    <p className="text-sm text-gray-600">
                      🕒 <strong className="font-medium text-gray-700">Thời gian:</strong>{" "}
                      {new Date(a.scheduled_at).toLocaleString("vi-VN")}
                    </p>
                    <p className="text-xs text-gray-400">Mã lịch hẹn: {a.id}</p>
                  </div>

                  <div className="flex items-center gap-3">
                    {a.status === "confirmed" && (
                      <Link
                        to={`/call/${a.id}`}
                        className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm flex items-center gap-1.5 transition-colors"
                      >
                        📹 Tham gia Video Call
                      </Link>
                    )}
                    {(a.status === "pending" || a.status === "confirmed") && (
                      <button
                        onClick={() => cancel.mutate({ id: a.id, status: a.status as "pending" | "confirmed" })}
                        disabled={cancel.isPending}
                        className="text-rose-500 hover:text-rose-700 border border-rose-200 hover:bg-rose-50 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                      >
                        Huỷ lịch
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Kết quả AI gần nhất */}
      {data.latest_ai_result && (
        <section className="bg-blue-50/70 border border-blue-200 rounded-xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-blue-900 flex items-center gap-2">
              🤖 Kết quả phân tích AI gần nhất
            </h2>
            <span className="text-xs text-blue-500">
              {new Date(data.latest_ai_result.created_at).toLocaleDateString("vi-VN")}
            </span>
          </div>
          <p className="text-sm text-gray-700 leading-relaxed bg-white p-3.5 rounded-lg border border-blue-100">
            {data.latest_ai_result.ai_diagnosis_text}
          </p>
        </section>
      )}

      {/* Đơn thuốc gần nhất */}
      {data.latest_prescription && (
        <section className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-emerald-900 flex items-center gap-2">
              💊 Đơn thuốc gần nhất từ Bác sĩ
            </h2>
            <span className="text-xs text-emerald-600">
              {new Date(data.latest_prescription.created_at).toLocaleDateString("vi-VN")}
            </span>
          </div>
          <p className="text-sm text-gray-700 leading-relaxed bg-white p-3.5 rounded-lg border border-emerald-100 whitespace-pre-wrap">
            {data.latest_prescription.prescription}
          </p>
        </section>
      )}
    </div>
  );
}