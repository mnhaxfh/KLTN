// apps/doctor-admin-app/src/pages/ReceptionistScheduleManagerPage.tsx
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createScheduleApi } from "@app/api-client";

const scheduleApi = createScheduleApi(api);

function toIso(d: Date) {
  return d.toISOString().slice(0, 10);
}

export default function ReceptionistScheduleManagerPage() {
  const queryClient = useQueryClient();
  const [doctorId, setDoctorId] = useState("");
  const [viewDate, setViewDate] = useState(new Date());
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth() + 1; // 1-indexed

  // Danh sách bác sĩ đã được duyệt
  const { data: doctors } = useQuery({
    queryKey: ["all-doctors"],
    queryFn: () =>
      api
        .get("/admin/doctors", { params: { approval_status: "approved" } })
        .then((r) => r.data),
  });

  // Lịch hiện tại của bác sĩ đang chọn
  const fromDate = toIso(new Date(year, month - 1, 1));
  const toDate = toIso(new Date(year, month, 0));
  const { data: currentWorkdays } = useQuery({
    queryKey: ["schedule", doctorId, year, month],
    queryFn: () => scheduleApi.listMyWorkdays(fromDate, toDate, doctorId),
    enabled: !!doctorId,
  });

  // pendingDays = ngày đang được chọn trên UI (chưa save)
  const [pendingDays, setPendingDays] = useState<number[]>([]);
  useEffect(() => {
    if (currentWorkdays) {
      setPendingDays(
        currentWorkdays.map((w: any) => new Date(w.work_date + "T00:00:00").getDate())
      );
    }
  }, [currentWorkdays, doctorId, year, month]);

  const [lastResult, setLastResult] = useState<{
    added: number[];
    removed: number[];
    failed: { day: number; reason: string }[];
  } | null>(null);

  const bulkSave = useMutation({
    mutationFn: () =>
      scheduleApi.bulkSetMonth(doctorId, year, month, pendingDays),
    onSuccess: (result: any) => {
      setLastResult(result);
      queryClient.invalidateQueries({ queryKey: ["schedule", doctorId] });
    },
    onError: (err: any) => {
      alert(err?.response?.data?.detail ?? "Lỗi khi lưu lịch.");
    },
  });

  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDayOfWeek = new Date(year, month - 1, 1).getDay();
  const today = toIso(new Date());

  const toggleDay = (day: number) => {
    const iso = toIso(new Date(year, month - 1, day));
    if (iso < today) return; // không toggle ngày đã qua
    setPendingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
    setLastResult(null); // reset result khi user thay đổi
  };

  return (
    <div className="max-w-lg mx-auto mt-8 space-y-4">
      <h1 className="text-xl font-semibold">Quản lý lịch làm việc bác sĩ</h1>

      {/* ── Chọn bác sĩ ── */}
      <select
        value={doctorId}
        onChange={(e) => {
          setDoctorId(e.target.value);
          setLastResult(null);
        }}
        className="w-full border rounded-lg p-2 text-sm"
      >
        <option value="">-- Chọn bác sĩ --</option>
        {doctors?.map((d: any) => (
          <option key={d.doctor_id} value={d.doctor_id}>
            {d.full_name}
            {d.specialty ? ` — ${d.specialty}` : ""}
          </option>
        ))}
      </select>

      {doctorId && (
        <>
          {/* ── Navigation tháng ── */}
          <div className="flex justify-between items-center">
            <button
              onClick={() => setViewDate(new Date(year, month - 2, 1))}
              className="px-3 py-1 border rounded hover:bg-gray-50 text-sm"
            >
              ‹
            </button>
            <span className="font-medium text-sm">
              Tháng {month}/{year}
            </span>
            <button
              onClick={() => setViewDate(new Date(year, month, 1))}
              className="px-3 py-1 border rounded hover:bg-gray-50 text-sm"
            >
              ›
            </button>
          </div>

          {/* ── Lưới ngày ── */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {["CN", "T2", "T3", "T4", "T5", "T6", "T7"].map((d) => (
              <div key={d} className="text-gray-400 font-medium py-1">
                {d}
              </div>
            ))}
            {Array.from({ length: firstDayOfWeek }).map((_, i) => (
              <div key={`pad-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const day = i + 1;
              const iso = toIso(new Date(year, month - 1, day));
              const isPast = iso < today;
              const selected = pendingDays.includes(day);
              return (
                <button
                  key={day}
                  disabled={isPast}
                  onClick={() => toggleDay(day)}
                  className={`aspect-square rounded font-medium transition-colors ${
                    isPast
                      ? "text-gray-200 cursor-not-allowed"
                      : selected
                      ? "bg-blue-600 text-white hover:bg-blue-700"
                      : "hover:bg-blue-50 border"
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {/* ── Nút lưu ── */}
          <button
            onClick={() => bulkSave.mutate()}
            disabled={bulkSave.isPending}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-4 py-2.5 text-sm font-medium disabled:opacity-50 transition-colors"
          >
            {bulkSave.isPending ? "Đang lưu..." : "Lưu lịch tháng"}
          </button>

          {/* ── Kết quả sau khi lưu ── */}
          {lastResult && (
            <div className="border rounded-lg p-3 text-sm space-y-1">
              {lastResult.added.length > 0 && (
                <p className="text-green-700">
                  ✅ Đã thêm: ngày {lastResult.added.join(", ")}
                </p>
              )}
              {lastResult.removed.length > 0 && (
                <p className="text-gray-600">
                  🗑 Đã xoá: ngày {lastResult.removed.join(", ")}
                </p>
              )}
              {lastResult.failed.length > 0 && (
                <div className="border border-yellow-300 bg-yellow-50 rounded p-2 space-y-0.5 mt-1">
                  <p className="font-medium text-yellow-800">
                    ⚠️ {lastResult.failed.length} ngày không lưu được:
                  </p>
                  {lastResult.failed.map((f) => (
                    <p key={f.day} className="text-yellow-700 text-xs">
                      Ngày {f.day}: {f.reason}
                    </p>
                  ))}
                </div>
              )}
              {lastResult.added.length === 0 &&
                lastResult.removed.length === 0 &&
                lastResult.failed.length === 0 && (
                  <p className="text-gray-500 text-xs">Không có thay đổi nào.</p>
                )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
