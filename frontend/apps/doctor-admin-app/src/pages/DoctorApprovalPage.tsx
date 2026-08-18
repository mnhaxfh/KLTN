// apps/doctor-admin-app/src/pages/DoctorApprovalPage.tsx
import { usePendingDoctors, useApproveDoctor } from "../hooks/useAdmin";
import type { components } from "@app/types/api";

type DoctorAdminOut = components["schemas"]["DoctorAdminOut"];

export default function DoctorApprovalPage() {
  const { data: doctors, isLoading } = usePendingDoctors();
  const approve = useApproveDoctor();

  if (isLoading) return <div className="p-6">Đang tải...</div>;

  return (
    <div className="max-w-2xl mx-auto mt-8 space-y-3">
      <h1 className="text-xl font-semibold">Bác sĩ chờ duyệt</h1>

      {doctors?.length === 0 && <p className="text-gray-500">Không có bác sĩ nào đang chờ duyệt.</p>}

      {doctors?.map((d: DoctorAdminOut) => (
        <div key={d.doctor_id} className="border rounded p-4 flex justify-between items-center">
          <div>
            <p className="font-medium">{d.full_name}</p>
            <p className="text-sm text-gray-500">
              {d.specialty} · {d.experience_years ?? 0} năm kinh nghiệm
            </p>
          </div>
          <button
            onClick={() => approve.mutate(d.doctor_id)}
            disabled={approve.isPending}
            className="bg-green-600 text-white rounded px-4 py-2 text-sm disabled:opacity-50"
          >
            Duyệt
          </button>
        </div>
      ))}

      <p className="text-xs text-gray-400">
        Chưa có nút "Từ chối" — backend hiện chỉ hỗ trợ API duyệt (xem mục 8.2).
      </p>
    </div>
  );
}