// apps/doctor-admin-app/src/pages/AppointmentRequestsPage.tsx
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAppointmentApi, useAuthStore } from "@app/api-client";
import { Link } from "react-router-dom";

const appointmentApi = createAppointmentApi(api);

const STATUS_LABEL: Record<string, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  completed: "Đã hoàn thành",
  cancelled: "Đã huỷ",
};

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  confirmed: "bg-emerald-100 text-emerald-800",
  completed: "bg-gray-100 text-gray-700",
  cancelled: "bg-rose-100 text-rose-700",
};

// Hành động hợp lệ cho từng role × trạng thái
const ACTIONS_DOCTOR: Record<string, { label: string; status: "confirmed" | "completed" | "cancelled" }[]> = {
  pending: [
    { label: "Xác nhận", status: "confirmed" },
    { label: "Từ chối", status: "cancelled" },
  ],
  confirmed: [
    { label: "Hoàn thành", status: "completed" },
    { label: "Huỷ", status: "cancelled" },
  ],
};

// Lễ tân: xác nhận + huỷ (không completed — việc đó của bác sĩ sau khi khám xong)
const ACTIONS_RECEPTIONIST: Record<string, { label: string; status: "confirmed" | "completed" | "cancelled" }[]> = {
  pending: [
    { label: "Xác nhận", status: "confirmed" },
    { label: "Huỷ", status: "cancelled" },
  ],
  confirmed: [
    { label: "Huỷ", status: "cancelled" },
  ],
};

export default function AppointmentRequestsPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const isReceptionist = user?.role === "receptionist";

  const { data: appointments, isLoading } = useQuery({
    queryKey: ["appointments"],
    // Lễ tân thấy toàn bộ, bác sĩ chỉ thấy của mình — backend tự lọc theo role
    queryFn: () => appointmentApi.list(),
  });

  const updateStatus = useMutation({
    mutationFn: ({
      id,
      status,
      cancel_reason,
    }: {
      id: string;
      status: "confirmed" | "completed" | "cancelled";
      cancel_reason?: string;
    }) => appointmentApi.updateStatus(id, { status, cancel_reason }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["appointments"] }),
  });

  if (isLoading) return <div className="p-6 text-gray-500">Đang tải...</div>;

  const actionMap = isReceptionist ? ACTIONS_RECEPTIONIST : ACTIONS_DOCTOR;
  const title = isReceptionist ? "Tất cả lịch hẹn" : "Lịch hẹn của tôi";

  return (
    <div className="max-w-3xl mx-auto mt-8 space-y-3">
      <div className="flex justify-between items-center">
        <h1 className="text-xl font-semibold">{title}</h1>
        {appointments && (
          <span className="text-xs text-gray-400">{appointments.length} lịch hẹn</span>
        )}
      </div>

      {appointments?.length === 0 && (
        <p className="text-gray-500 text-sm py-8 text-center">Chưa có lịch hẹn nào.</p>
      )}

      {appointments?.map((a) => {
        const actions = actionMap[a.status] ?? [];
        return (
          <div
            key={a.id}
            className="border rounded-lg p-4 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-medium text-sm">
                  {new Date(a.scheduled_at).toLocaleString("vi-VN")}
                </p>
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                    STATUS_BADGE[a.status] ?? "bg-gray-100 text-gray-600"
                  }`}
                >
                  {STATUS_LABEL[a.status] ?? a.status}
                </span>
              </div>
              {a.reason && (
                <p className="text-xs text-gray-500">{a.reason}</p>
              )}
              {a.cancel_reason && (
                <p className="text-xs text-rose-500">Lý do huỷ: {a.cancel_reason}</p>
              )}
              {isReceptionist && (
                <p className="text-xs text-gray-400">
                  Bác sĩ ID: {a.doctor_id} · Bệnh nhân ID: {a.patient_id}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Nút thay đổi trạng thái */}
              {actions.map((action) => (
                <button
                  key={action.status}
                  onClick={() =>
                    updateStatus.mutate({ id: a.id, status: action.status })
                  }
                  disabled={updateStatus.isPending}
                  className={`border rounded px-3 py-1.5 text-xs font-medium hover:bg-gray-50 transition-colors disabled:opacity-50 ${
                    action.status === "cancelled"
                      ? "border-rose-200 text-rose-600 hover:bg-rose-50"
                      : action.status === "confirmed"
                      ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                      : "border-gray-200 text-gray-700"
                  }`}
                >
                  {action.label}
                </button>
              ))}

              {/* Video call (chỉ bác sĩ) */}
              {a.status === "confirmed" && !isReceptionist && (
                <Link
                  to={`/call/${a.id}`}
                  className="border rounded px-3 py-1.5 text-xs font-medium hover:bg-gray-50 transition-colors"
                >
                  📹 Video call
                </Link>
              )}

              {/* Xem hồ sơ bệnh nhân */}
              {(a.status === "confirmed" || a.status === "completed") && (
                <Link
                  to={`/doctor/patients/${a.patient_id}`}
                  className="text-blue-600 text-xs hover:underline"
                >
                  Xem hồ sơ
                </Link>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
