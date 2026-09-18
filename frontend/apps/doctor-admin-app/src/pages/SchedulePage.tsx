// apps/doctor-admin-app/src/pages/SchedulePage.tsx
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { createScheduleApi } from "@app/api-client";

const scheduleApi = createScheduleApi(api);

function toIso(d: Date) {
  return d.toISOString().slice(0, 10);
}

const STATUS_STYLE: Record<string, string> = {
  AVAILABLE: "bg-green-100 text-green-800 border-green-200",
  BLOCKED:   "bg-gray-100 text-gray-500 border-gray-200 line-through",
  BOOKED:    "bg-blue-100 text-blue-800 border-blue-200 cursor-not-allowed",
  RESERVED:  "bg-yellow-100 text-yellow-800 border-yellow-200 cursor-not-allowed",
};

export default function SchedulePage() {
  const queryClient = useQueryClient();
  const [viewMonth, setViewMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const year  = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const fromDate = toIso(new Date(year, month, 1));
  const toDate   = toIso(new Date(year, month + 1, 0));

  // ── Lấy danh sách ngày đã đăng ký ────────────────────────────────────────
  const { data: myWorkdays } = useQuery({
    queryKey: ["schedule", "me", fromDate, toDate],
    queryFn:  () => scheduleApi.listMyWorkdays(fromDate, toDate),
  });

  const register = useMutation({
    mutationFn: (workDate: string) => scheduleApi.registerWorkday(workDate),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["schedule"] }),
  });

  const unregister = useMutation({
    mutationFn: (scheduleId: string) => scheduleApi.unregisterWorkday(scheduleId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["schedule"] });
      setSelectedDate(null);
    },
    onError: (err: any) => {
      alert(err?.response?.data?.detail ?? "Không thể bỏ đăng ký — đã có bệnh nhân đặt lịch.");
    },
  });

  // ── Slot của ngày đang chọn ───────────────────────────────────────────────
  const { data: slots, isFetching: slotsFetching } = useQuery({
    queryKey: ["slots", selectedDate],
    queryFn:  () => scheduleApi.getSlots(selectedDate!),
    enabled:  !!selectedDate,
  });

  const blockSlot = useMutation({
    mutationFn: (slotId: string) => scheduleApi.blockSlot(slotId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["slots", selectedDate] }),
    onError: (err: any) => alert(err?.response?.data?.detail ?? "Không thể block slot này."),
  });

  const unblockSlot = useMutation({
    mutationFn: (slotId: string) => scheduleApi.unblockSlot(slotId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["slots", selectedDate] }),
  });

  // ── Map ngày → scheduleId ─────────────────────────────────────────────────
  const workdayMap: Record<string, string> = {};
  for (const w of myWorkdays ?? []) {
    workdayMap[toIso(new Date(w.work_date + "T00:00:00"))] = w.id;
  }

  const daysInMonth    = new Date(year, month + 1, 0).getDate();
  const today          = toIso(new Date());
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const isActionPending = register.isPending || unregister.isPending;

  return (
    <div className="max-w-xl mx-auto mt-8 space-y-4">
      <h1 className="text-xl font-semibold">Lịch làm việc của tôi</h1>
      <p className="text-sm text-gray-500">
        Bấm ngày để đăng ký / bỏ đăng ký. Bấm ngày đã đăng ký để block/unblock từng slot.
      </p>

      {/* ── Navigation tháng ── */}
      <div className="flex justify-between items-center">
        <button onClick={() => setViewMonth(new Date(year, month - 1, 1))}
          className="px-3 py-1 border rounded hover:bg-gray-50 text-sm">‹</button>
        <span className="font-medium">Tháng {month + 1}/{year}</span>
        <button onClick={() => setViewMonth(new Date(year, month + 1, 1))}
          className="px-3 py-1 border rounded hover:bg-gray-50 text-sm">›</button>
      </div>

      {/* ── Lưới ngày ── */}
      <div className="grid grid-cols-7 gap-1 text-center text-sm">
        {["CN","T2","T3","T4","T5","T6","T7"].map((d) => (
          <div key={d} className="text-xs text-gray-400 font-medium py-1">{d}</div>
        ))}
        {Array.from({ length: firstDayOfWeek }).map((_, i) => <div key={`p${i}`} />)}

        {Array.from({ length: daysInMonth }, (_, i) => {
          const day        = i + 1;
          const iso        = toIso(new Date(year, month, day));
          const isPast     = iso < today;
          const scheduleId = workdayMap[iso];
          const isReg      = Boolean(scheduleId);
          const isSel      = iso === selectedDate;

          return (
            <button
              key={day}
              disabled={isPast || isActionPending}
              onClick={() => {
                if (isReg) {
                  // toggle panel slot khi bấm ngày đã đăng ký
                  setSelectedDate(isSel ? null : iso);
                } else {
                  register.mutate(iso);
                }
              }}
              title={isPast ? "Ngày đã qua" : isReg ? "Bấm để xem/quản lý slot, giữ Shift để bỏ đăng ký" : "Bấm để đăng ký"}
              className={`aspect-square rounded text-xs font-medium transition-all ${
                isPast
                  ? "text-gray-300 cursor-not-allowed"
                  : isSel
                  ? "ring-2 ring-blue-400 bg-blue-600 text-white"
                  : isReg
                  ? "bg-blue-600 text-white hover:bg-blue-700"
                  : "hover:bg-blue-50 text-gray-800 border"
              } ${isActionPending ? "opacity-60 cursor-wait" : ""}`}
            >
              {day}
            </button>
          );
        })}
      </div>

      {/* ── Legend ── */}
      <div className="flex gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1"><span className="w-3 h-3 bg-blue-600 rounded inline-block" /> Đã đăng ký</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 border rounded inline-block" /> Chưa đăng ký</span>
        <span className="flex items-center gap-1"><span className="w-3 h-3 bg-gray-100 rounded inline-block" /> Quá khứ</span>
      </div>

      {/* ── Panel slot của ngày đang chọn ── */}
      {selectedDate && (
        <div className="border rounded-xl p-4 space-y-3 bg-white shadow-sm">
          <div className="flex justify-between items-center">
            <p className="font-medium text-sm">
              Slot ngày {new Date(selectedDate + "T00:00:00").toLocaleDateString("vi-VN", {
                weekday: "long", day: "numeric", month: "numeric", year: "numeric"
              })}
            </p>
            <button
              onClick={() => unregister.mutate(workdayMap[selectedDate])}
              disabled={unregister.isPending}
              className="text-xs text-rose-600 border border-rose-200 rounded px-2 py-1 hover:bg-rose-50 disabled:opacity-50"
            >
              Bỏ đăng ký ngày này
            </button>
          </div>

          {slotsFetching ? (
            <p className="text-xs text-gray-400">Đang tải slot...</p>
          ) : (
            <>
              <p className="text-xs text-gray-400">
                Bấm slot <span className="text-green-700 font-medium">Trống</span> để block, bấm slot{" "}
                <span className="text-gray-500 font-medium line-through">Bị block</span> để mở lại.
                Slot <span className="text-blue-700 font-medium">Đã đặt</span> không thể thay đổi.
              </p>
              <div className="grid grid-cols-4 gap-2">
                {(slots ?? []).map((slot: any) => {
                  const canToggle = slot.status === "AVAILABLE" || slot.status === "BLOCKED";
                  const isLoading = (blockSlot.isPending || unblockSlot.isPending) &&
                    (blockSlot.variables === slot.id || unblockSlot.variables === slot.id);

                  return (
                    <button
                      key={slot.id}
                      disabled={!canToggle || isLoading}
                      onClick={() =>
                        slot.status === "AVAILABLE"
                          ? blockSlot.mutate(slot.id)
                          : unblockSlot.mutate(slot.id)
                      }
                      title={
                        slot.status === "BOOKED"   ? "Đã có bệnh nhân đặt" :
                        slot.status === "RESERVED" ? "Đang được giữ chỗ"  :
                        slot.status === "BLOCKED"  ? "Bấm để mở lại slot này" :
                        "Bấm để block slot này"
                      }
                      className={`border rounded p-2 text-xs font-medium transition-colors ${
                        STATUS_STYLE[slot.status] ?? "bg-gray-50"
                      } ${isLoading ? "opacity-50 cursor-wait" : canToggle ? "hover:opacity-80" : ""}`}
                    >
                      {new Date(slot.start_time).toLocaleTimeString("vi-VN", {
                        hour: "2-digit", minute: "2-digit",
                      })}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
