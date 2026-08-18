// apps/patient-app/src/pages/MyAppointmentsPage.tsx
import { Link } from "react-router-dom";
import { useMyAppointments, useCancelAppointment } from "../hooks/useAppointments";

const STATUS_CONFIG: Record<string, { label: string; badge: string }> = {
  pending: { label: "Chờ xác nhận", badge: "bg-amber-100 text-amber-800" },
  confirmed: { label: "Đã xác nhận", badge: "bg-emerald-100 text-emerald-800" },
  completed: { label: "Đã hoàn thành", badge: "bg-gray-100 text-gray-700" },
  cancelled: { label: "Đã huỷ", badge: "bg-rose-100 text-rose-700" },
};

export default function MyAppointmentsPage() {
  const { data: appointments, isLoading } = useMyAppointments();
  const cancel = useCancelAppointment();

  if (isLoading) {
    return <div className="p-8 text-center text-gray-500">Đang tải lịch khám của bạn...</div>;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex justify-between items-center bg-white border rounded-xl p-5 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">📅 Lịch khám của tôi</h1>
          <p className="text-sm text-gray-500 mt-1">
            Quản lý toàn bộ lịch khám tư vấn trực tuyến với Bác sĩ
          </p>
        </div>
        <Link
          to="/book"
          className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg shadow transition-colors flex items-center gap-1.5"
        >
          ➕ Đặt lịch khám mới
        </Link>
      </div>

      {appointments?.length === 0 ? (
        <div className="bg-white border rounded-xl p-10 text-center space-y-3 shadow-sm">
          <span className="text-4xl">📅</span>
          <h3 className="text-lg font-semibold text-gray-800">Chưa có lịch khám nào</h3>
          <p className="text-sm text-gray-500">
            Bạn chưa đăng ký cuộc hẹn khám trực tuyến nào với bác sĩ.
          </p>
          <Link
            to="/book"
            className="inline-block bg-blue-50 text-blue-600 hover:bg-blue-100 font-medium px-4 py-2 rounded-lg text-sm transition-colors mt-2"
          >
            Đăng ký lịch khám ngay
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {appointments?.map((a) => {
            const statusInfo = STATUS_CONFIG[a.status] ?? { label: a.status, badge: "bg-gray-100 text-gray-700" };
            return (
              <div
                key={a.id}
                className="bg-white border rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-gray-300 transition-all"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-gray-900 text-base">
                      🕒 {new Date(a.scheduled_at).toLocaleString("vi-VN")}
                    </span>
                    <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${statusInfo.badge}`}>
                      {statusInfo.label}
                    </span>
                  </div>

                  <p className="text-sm text-gray-600">
                    <strong className="font-medium text-gray-700">Lý do khám:</strong> {a.reason || "Không có ghi chú"}
                  </p>
                  <p className="text-xs text-gray-400">
                    Mã cuộc hẹn: {a.id} {a.cancel_reason && ` | Lý do huỷ: ${a.cancel_reason}`}
                  </p>
                </div>

                <div className="flex items-center gap-3 self-start md:self-auto">
                  {a.status === "confirmed" && (
                    <Link
                      to={`/call/${a.id}`}
                      className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow flex items-center gap-1.5 transition-colors"
                    >
                      📹 Tham gia Video Call
                    </Link>
                  )}

                  {(a.status === "pending" || a.status === "confirmed") && (
                    <button
                      onClick={() => cancel.mutate({ id: a.id, status: a.status as "pending" | "confirmed" })}
                      disabled={cancel.isPending}
                      className="text-rose-600 hover:bg-rose-50 border border-rose-200 text-xs font-medium px-3.5 py-2 rounded-lg transition-colors disabled:opacity-50"
                    >
                      Huỷ lịch khám
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}