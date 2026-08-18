// apps/doctor-admin-app/src/pages/AppointmentRequestsPage.tsx
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createAppointmentApi } from "@app/api-client";
import { Link } from "react-router-dom";

const appointmentApi = createAppointmentApi(api);

const NEXT_ACTION: Record<string, { label: string; status: "confirmed" | "completed" | "cancelled" }[]> = {
  pending: [
    { label: "Xác nhận", status: "confirmed" },
    { label: "Từ chối", status: "cancelled" },
  ],
  confirmed: [
    { label: "Hoàn thành", status: "completed" },
    { label: "Huỷ", status: "cancelled" },
  ],
};

export default function AppointmentRequestsPage() {
  const queryClient = useQueryClient();
  const { data: appointments, isLoading } = useQuery({
    queryKey: ["appointments"],
    queryFn: () => appointmentApi.list(),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "confirmed" | "completed" | "cancelled" }) =>
      appointmentApi.updateStatus(id, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["appointments"] }),
  });

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-3xl mx-auto mt-8 space-y-3">
      <h1 className="text-xl font-semibold">Lịch hẹn của tôi</h1>

      {appointments?.map((a) => (
        <div key={a.id} className="border rounded p-4 flex justify-between items-center">
          <div>
            <p className="font-medium">{new Date(a.scheduled_at).toLocaleString("vi-VN")}</p>
            <p className="text-sm text-gray-500">{a.reason}</p>
            <span className="text-xs text-gray-400">{a.status}</span>
          </div>

          <div className="flex gap-2">
            {(NEXT_ACTION[a.status] ?? []).map((action) => (
              <button
                key={action.status}
                onClick={() => updateStatus.mutate({ id: a.id, status: action.status })}
                disabled={updateStatus.isPending}
                className="border rounded px-3 py-1 text-sm hover:bg-gray-50"
              >
                {action.label}
              </button>
            ))}
          </div>
          {a.status === "confirmed" && (
            <Link to={`/call/${a.id}`} className="border rounded px-3 py-1 text-sm hover:bg-gray-50">
              📹 Video call
            </Link>
          )}
          {(a.status === "confirmed" || a.status === "completed") && (
            <Link to={`/doctor/patients/${a.patient_id}`} className="text-blue-600 text-sm hover:underline">
              Xem hồ sơ
            </Link>
          )}
        </div>
      ))}
    </div>
  );
}