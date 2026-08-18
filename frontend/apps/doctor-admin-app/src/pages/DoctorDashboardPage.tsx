// apps/doctor-admin-app/src/pages/DoctorDashboardPage.tsx
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useDoctorDashboard } from "../hooks/useDoctor";
import { api } from "../api";
import { createAppointmentApi } from "@app/api-client";

const appointmentApi = createAppointmentApi(api);

const CARDS = [
  { key: "today_appointments", label: "Lịch hẹn hôm nay", color: "bg-blue-50 text-blue-700 border-blue-200" },
  { key: "in_progress", label: "Đang khám", color: "bg-amber-50 text-amber-700 border-amber-200" },
  { key: "completed_today", label: "Đã hoàn thành hôm nay", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  { key: "pending_patients", label: "Đang chờ xác nhận", color: "bg-purple-50 text-purple-700 border-purple-200" },
] as const;

const STATUS_CONFIG: Record<string, { label: string; badge: string }> = {
  pending: { label: "Chờ xác nhận", badge: "bg-amber-100 text-amber-800" },
  confirmed: { label: "Đã xác nhận", badge: "bg-emerald-100 text-emerald-800" },
  completed: { label: "Đã hoàn thành", badge: "bg-gray-100 text-gray-700" },
  cancelled: { label: "Đã huỷ", badge: "bg-rose-100 text-rose-700" },
};

export default function DoctorDashboardPage() {
  const queryClient = useQueryClient();
  const { data: stats, isLoading: isStatsLoading } = useDoctorDashboard();

  const { data: appointments, isLoading: isApptsLoading } = useQuery({
    queryKey: ["appointments"],
    queryFn: () => appointmentApi.list(),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "confirmed" | "completed" | "cancelled" }) =>
      appointmentApi.updateStatus(id, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["doctor", "dashboard"] });
    },
  });

  const isLoading = isStatsLoading || isApptsLoading;

  if (isLoading) {
    return <div className="p-8 text-center text-gray-500">Đang tải dữ liệu bác sĩ...</div>;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tổng quan Bác sĩ</h1>
        <p className="text-sm text-gray-500 mt-1">
          Theo dõi lịch hẹn khám bệnh và điều khiển các cuộc gọi tư vấn trực tuyến
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {CARDS.map((c) => (
          <div key={c.key} className={`border rounded-xl p-5 shadow-sm ${c.color}`}>
            <p className="text-3xl font-extrabold">{stats?.[c.key] ?? 0}</p>
            <p className="text-xs font-medium mt-1 opacity-80">{c.label}</p>
          </div>
        ))}
      </div>

      {/* Appointment List Section */}
      <div className="bg-white border rounded-xl shadow-sm p-6 space-y-4">
        <div className="flex justify-between items-center pb-3 border-b">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            📅 Danh sách Lịch hẹn Khám bệnh
          </h2>
          <Link
            to="/appointments"
            className="text-sm font-medium text-blue-600 hover:text-blue-800 transition-colors"
          >
            Quản lý tất cả →
          </Link>
        </div>

        {appointments?.length === 0 ? (
          <div className="text-center py-10 text-gray-400">
            Hiện tại chưa có lịch hẹn nào.
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {appointments?.map((a) => {
              const statusInfo = STATUS_CONFIG[a.status] ?? { label: a.status, badge: "bg-gray-100 text-gray-700" };
              return (
                <div
                  key={a.id}
                  className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-gray-50/80 px-3 rounded-lg transition-colors"
                >
                  <div className="space-y-1">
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
                    <p className="text-xs text-gray-400">Mã cuộc hẹn: {a.id}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {a.status === "pending" && (
                      <>
                        <button
                          onClick={() => updateStatus.mutate({ id: a.id, status: "confirmed" })}
                          disabled={updateStatus.isPending}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium px-3.5 py-2 rounded-lg transition-colors shadow-sm disabled:opacity-50"
                        >
                          ✓ Xác nhận
                        </button>
                        <button
                          onClick={() => updateStatus.mutate({ id: a.id, status: "cancelled" })}
                          disabled={updateStatus.isPending}
                          className="bg-gray-100 hover:bg-rose-50 text-rose-600 border border-gray-200 text-xs font-medium px-3.5 py-2 rounded-lg transition-colors disabled:opacity-50"
                        >
                          ✕ Từ chối
                        </button>
                      </>
                    )}

                    {a.status === "confirmed" && (
                      <Link
                        to={`/call/${a.id}`}
                        className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm flex items-center gap-1.5 transition-colors"
                      >
                        📹 Tham gia Video Call
                      </Link>
                    )}

                    {(a.status === "confirmed" || a.status === "completed") && (
                      <Link
                        to={`/doctor/patients/${a.patient_id}`}
                        className="border border-gray-300 hover:bg-gray-100 text-gray-700 text-xs font-medium px-3.5 py-2 rounded-lg transition-colors"
                      >
                        📄 Xem hồ sơ
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}