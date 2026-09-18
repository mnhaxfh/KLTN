import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Loader2,
  Plus,
  Save,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { createScheduleApi } from "@app/api-client";
import { Button } from "../components/ui/button";
import { api } from "../api";

const scheduleApi = createScheduleApi(api);

const WEEKDAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;
const WEEKDAY_FULL = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ Nhật"] as const;

type DoctorSummary = {
  doctor_id: string;
  full_name: string;
  specialty?: string | null;
};

type Workday = { work_date: string };
type DaysByDoctor = Record<string, number[]>;

type SaveResult = {
  added: number[];
  removed: number[];
  failed: { day: number; reason: string }[];
};

type DoctorSaveOutcome = {
  doctorId: string;
  result?: SaveResult;
  error?: string;
};

type CalendarDayCellProps = {
  day: number | null;
  index: number;
  year: number;
  monthIndex: number;
  today: string;
  selectedForDetail: boolean;
  doctorNames: string[];
  onSelect: (day: number) => void;
};

function toLocalIso(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getMondayFirstOffset(year: number, monthIndex: number) {
  const sundayFirst = new Date(year, monthIndex, 1).getDay();
  return sundayFirst === 0 ? 6 : sundayFirst - 1;
}

function buildCalendarCells(year: number, monthIndex: number): Array<number | null> {
  const leading = getMondayFirstOffset(year, monthIndex);
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: days }, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function sameDays(first: number[], second: number[]) {
  return [...first].sort((a, b) => a - b).join(",") === [...second].sort((a, b) => a - b).join(",");
}

function formatMonth(year: number, month: number) {
  return `Tháng ${month}/${year}`;
}

function getInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function getWeekdayIndex(date: Date) {
  const sundayFirst = date.getDay();
  return sundayFirst === 0 ? 6 : sundayFirst - 1;
}

function getDateLabel(year: number, monthIndex: number, day: number) {
  return `${WEEKDAY_FULL[getWeekdayIndex(new Date(year, monthIndex, day))]} ngày ${day}/${monthIndex + 1}/${year}`;
}

function getDaysFromWorkdays(workdays: Workday[] | undefined, year: number, monthIndex: number) {
  const month = String(monthIndex + 1).padStart(2, "0");
  return [...new Set(
    (workdays ?? [])
      .filter((workday) => workday.work_date.slice(0, 7) === `${year}-${month}`)
      .map((workday) => Number(workday.work_date.slice(8, 10)))
      .filter((day) => Number.isInteger(day) && day > 0),
  )].sort((a, b) => a - b);
}

function CalendarDayCell({ day, index, year, monthIndex, today, selectedForDetail, doctorNames, onSelect }: CalendarDayCellProps) {
  if (day === null) {
    return <div aria-hidden="true" className="min-h-24 border-b border-r border-clinic-border bg-slate-50/70 p-3 sm:min-h-[118px]" />;
  }

  const iso = toLocalIso(new Date(year, monthIndex, day));
  const isPast = iso < today;
  const isToday = iso === today;
  const isSunday = index % 7 === 6;
  const dateLabel = getDateLabel(year, monthIndex, day);
  const hasWorkingDoctors = doctorNames.length > 0;

  return (
    <Button
      type="button"
      variant="ghost"
      aria-current={isToday ? "date" : undefined}
      aria-pressed={selectedForDetail}
      aria-label={`${dateLabel}. ${hasWorkingDoctors ? `${doctorNames.length} bác sĩ: ${doctorNames.join(", ")}` : "Chưa có bác sĩ làm việc"}`}
      onClick={() => onSelect(day)}
      className={`group relative h-auto min-h-24 w-full rounded-none border-b border-r border-clinic-border p-2.5 text-left transition-colors focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-clinic-blue sm:min-h-[118px] sm:p-3 ${index % 7 === 6 ? "border-r-0" : ""} ${
        selectedForDetail
          ? "bg-clinic-blue-soft"
          : isSunday
            ? "bg-clinic-weekend hover:bg-rose-50"
            : hasWorkingDoctors
              ? "bg-blue-50/70 hover:bg-blue-100/70"
              : "bg-white hover:bg-blue-50/50"
      } ${isToday ? "ring-2 ring-inset ring-clinic-blue" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
          selectedForDetail || hasWorkingDoctors || isToday
            ? "bg-clinic-blue text-white"
            : isSunday
              ? "text-rose-600"
              : isPast
                ? "text-clinic-subtle"
                : "text-clinic-ink"
        }`}>{day}</span>
        {isToday && <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-clinic-blue">Hôm nay</span>}
        {isSunday && !isToday && <span className="text-[10px] font-medium italic text-rose-400">Nghỉ</span>}
      </div>

      <div className="mt-4 space-y-1">
        {hasWorkingDoctors ? (
          <>
            {doctorNames.slice(0, 2).map((name) => (
              <p key={name} className="truncate rounded border border-clinic-blue-border bg-white/80 px-1.5 py-1 text-[10px] font-semibold text-clinic-blue" title={name}>{name}</p>
            ))}
            {doctorNames.length > 2 && <p className="text-[10px] font-semibold text-clinic-blue">+{doctorNames.length - 2} bác sĩ khác</p>}
          </>
        ) : isSunday ? (
          <span className="text-[11px] italic text-rose-400">Nghỉ định kỳ</span>
        ) : isPast ? (
          <span className="text-[11px] font-medium text-clinic-subtle">Đã qua</span>
        ) : (
          <span className="text-[11px] text-clinic-subtle group-hover:text-clinic-blue">Chưa có lịch</span>
        )}
      </div>
    </Button>
  );
}

function CalendarLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-clinic-border bg-slate-50/60 px-4 py-3 text-[11px] text-clinic-muted sm:px-5">
      <span className="font-semibold text-clinic-ink">Chú thích:</span>
      <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-clinic-blue-soft ring-1 ring-clinic-blue-border" aria-hidden="true" />Có bác sĩ làm việc</span>
      <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm border border-clinic-border bg-white" aria-hidden="true" />Chưa có lịch</span>
      <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-clinic-weekend ring-1 ring-clinic-weekend-border" aria-hidden="true" />Chủ Nhật / ngày nghỉ</span>
      <span className="ml-auto text-clinic-subtle">Nhấp vào một ngày để xem và thêm bác sĩ</span>
    </div>
  );
}

function DoctorAssignmentCard({ doctor, disabled, onRemove }: { doctor: DoctorSummary; disabled: boolean; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-clinic-blue-border bg-clinic-blue-soft p-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-clinic-blue text-xs font-bold text-white">{getInitials(doctor.full_name)}</div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-clinic-ink">{doctor.full_name}</p>
        <p className="truncate text-xs text-clinic-muted">{doctor.specialty ?? "Bác sĩ đã được duyệt"}</p>
        <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-clinic-blue"><Clock3 className="h-3 w-3" aria-hidden="true" /> Có lịch làm việc trong ngày</p>
      </div>
      <Button type="button" variant="ghost" size="icon" disabled={disabled} onClick={onRemove} aria-label={`Xóa ${doctor.full_name} khỏi ngày này`} className="h-8 w-8 shrink-0 text-clinic-muted hover:bg-rose-50 hover:text-rose-600">
        <UserMinus className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

function SelectedDayPanel({ selectedDay, year, monthIndex, today, workingDoctors, availableDoctors, isScheduleLoading, scheduleError, onAddDoctor, onRemoveDoctor }: {
  selectedDay: number;
  year: number;
  monthIndex: number;
  today: string;
  workingDoctors: DoctorSummary[];
  availableDoctors: DoctorSummary[];
  isScheduleLoading: boolean;
  scheduleError: boolean;
  onAddDoctor: (doctorId: string) => void;
  onRemoveDoctor: (doctorId: string) => void;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const iso = toLocalIso(new Date(year, monthIndex, selectedDay));
  const isPast = iso < today;
  const label = getDateLabel(year, monthIndex, selectedDay);

  useEffect(() => setIsAdding(false), [selectedDay, year, monthIndex]);

  return (
    <section className="overflow-hidden rounded-2xl border border-clinic-border bg-white shadow-xs" aria-labelledby="selected-day-title">
      <div className="flex flex-col gap-4 bg-clinic-blue px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border border-white/30 bg-white/15">
            <span className="text-[10px] text-blue-100">{WEEKDAY_LABELS[getWeekdayIndex(new Date(year, monthIndex, selectedDay))]}</span>
            <span className="text-xl font-bold leading-none">{selectedDay}</span>
          </div>
          <div>
            <h2 id="selected-day-title" className="text-sm font-bold">Bác sĩ làm việc — {label}</h2>
            <p className="mt-1 text-xs text-blue-100">Chọn “Thêm bác sĩ” để phân công thêm người cho ngày này.</p>
          </div>
        </div>
        <Button type="button" variant="outline" disabled={isPast || isScheduleLoading || availableDoctors.length === 0} onClick={() => setIsAdding((current) => !current)} className="border-white/40 bg-white text-clinic-blue hover:bg-blue-50 disabled:opacity-60">
          {isAdding ? <X className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
          {isAdding ? "Đóng danh sách" : "Thêm bác sĩ"}
        </Button>
      </div>

      {isAdding && (
        <div className="border-b border-clinic-blue-border bg-blue-50/60 px-4 py-4 sm:px-5" role="region" aria-label="Danh sách bác sĩ đã được duyệt">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div><p className="text-sm font-bold text-clinic-ink">Bác sĩ đã được duyệt</p><p className="mt-0.5 text-xs text-clinic-muted">Chọn một bác sĩ để thêm vào {label}.</p></div>
            <span className="text-xs font-semibold text-clinic-blue">{availableDoctors.length} có thể thêm</span>
          </div>
          {availableDoctors.length === 0 ? (
            <p className="rounded-lg border border-dashed border-clinic-blue-border bg-white px-3 py-4 text-center text-xs text-clinic-muted">Tất cả bác sĩ đã được thêm vào ngày này.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {availableDoctors.map((doctor) => (
                <Button key={doctor.doctor_id} type="button" variant="ghost" onClick={() => { onAddDoctor(doctor.doctor_id); setIsAdding(false); }} className="h-auto justify-start gap-3 rounded-lg border border-clinic-border bg-white px-3 py-2.5 text-left hover:border-clinic-blue-border hover:bg-clinic-blue-soft">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[10px] font-bold text-clinic-blue">{getInitials(doctor.full_name)}</span>
                  <span className="min-w-0"><span className="block truncate text-xs font-bold text-clinic-ink">{doctor.full_name}</span><span className="mt-0.5 block truncate text-[11px] font-normal text-clinic-muted">{doctor.specialty ?? "Bác sĩ đã được duyệt"}</span></span>
                  <Plus className="ml-auto h-4 w-4 shrink-0 text-clinic-blue" aria-hidden="true" />
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="p-4 sm:p-5">
        {isScheduleLoading ? (
          <div className="flex items-center gap-2 py-5 text-sm text-clinic-muted" role="status"><Loader2 className="h-4 w-4 animate-spin text-clinic-blue" aria-hidden="true" /> Đang tải danh sách bác sĩ...</div>
        ) : scheduleError ? (
          <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-4 text-sm text-rose-800" role="alert"><AlertCircle className="h-4 w-4" aria-hidden="true" /> Một số lịch bác sĩ chưa tải được. Vui lòng thử lại.</div>
        ) : workingDoctors.length === 0 ? (
          <div className="py-5 text-center"><Users className="mx-auto h-7 w-7 text-clinic-subtle" aria-hidden="true" /><p className="mt-2 text-sm font-semibold text-clinic-ink">Chưa có bác sĩ làm việc trong ngày này</p><p className="mt-1 text-xs text-clinic-muted">Bấm “Thêm bác sĩ” để chọn từ danh sách đã được duyệt.</p></div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{workingDoctors.map((doctor) => <DoctorAssignmentCard key={doctor.doctor_id} doctor={doctor} disabled={isPast} onRemove={() => onRemoveDoctor(doctor.doctor_id)} />)}</div>
        )}
      </div>
    </section>
  );
}

function BottomSaveBar({ dirtyDoctors, dirtyDayCount, month, year, isSaving, onSave }: { dirtyDoctors: DoctorSummary[]; dirtyDayCount: number; month: number; year: number; isSaving: boolean; onSave: () => void }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-clinic-blue-border bg-white px-5 py-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="flex items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-clinic-blue"><Save className="h-4 w-4" aria-hidden="true" /></div><div><p className="text-sm font-semibold text-clinic-ink">{dirtyDoctors.length > 0 ? `Sẵn sàng lưu thay đổi tháng ${month}/${year}` : "Lịch tháng đã được đồng bộ"}</p><p className="mt-0.5 text-xs text-clinic-muted">{dirtyDoctors.length > 0 ? `${dirtyDoctors.length} bác sĩ · ${dirtyDayCount} ngày thay đổi chưa lưu${dirtyDoctors.length <= 2 ? ` · ${dirtyDoctors.map((doctor) => doctor.full_name).join(", ")}` : ""}` : "Chọn ngày và thêm bác sĩ, sau đó lưu tất cả thay đổi ở đây."}</p></div></div>
      <Button type="button" onClick={onSave} disabled={isSaving || dirtyDoctors.length === 0} className="h-11 shrink-0 bg-clinic-blue px-5 text-sm font-semibold text-white hover:bg-blue-700">{isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}{isSaving ? "Đang lưu..." : "Lưu tất cả thay đổi"}</Button>
    </section>
  );
}

export default function ReceptionistScheduleManagerPage() {
  const queryClient = useQueryClient();
  const [viewDate, setViewDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState<number | null>(new Date().getDate());
  const [baselineDaysByDoctor, setBaselineDaysByDoctor] = useState<DaysByDoctor>({});
  const [pendingDaysByDoctor, setPendingDaysByDoctor] = useState<DaysByDoctor>({});
  const [initializedScheduleKey, setInitializedScheduleKey] = useState("");
  const [saveError, setSaveError] = useState("");
  const [lastSave, setLastSave] = useState<DoctorSaveOutcome[] | null>(null);

  const year = viewDate.getFullYear();
  const monthIndex = viewDate.getMonth();
  const month = monthIndex + 1;
  const today = toLocalIso(new Date());
  const fromDate = toLocalIso(new Date(year, monthIndex, 1));
  const toDate = toLocalIso(new Date(year, monthIndex + 1, 0));

  const doctorsQuery = useQuery<DoctorSummary[]>({
    queryKey: ["all-doctors"],
    queryFn: () => api.get<DoctorSummary[]>("/admin/doctors", { params: { approval_status: "approved" } }).then((response) => response.data),
  });
  const doctors = useMemo(() => doctorsQuery.data ?? [], [doctorsQuery.data]);
  const scheduleKey = `${year}-${month}-${doctors.map((doctor) => doctor.doctor_id).join(",")}`;
  const scheduleQueries = useQueries({
    queries: doctors.map((doctor) => ({
      queryKey: ["schedule-overview", doctor.doctor_id, year, month],
      queryFn: () => scheduleApi.listMyWorkdays(fromDate, toDate, doctor.doctor_id) as Promise<Workday[]>,
      enabled: !doctorsQuery.isLoading && !doctorsQuery.isError,
      staleTime: 30_000,
    })),
  });
  const allSchedulesLoading = doctors.length > 0 && scheduleQueries.some((query) => query.isLoading);
  const allSchedulesReady = doctors.length === 0 || scheduleQueries.length === doctors.length && scheduleQueries.every((query) => !query.isLoading);
  const hasScheduleError = scheduleQueries.some((query) => query.isError);

  useEffect(() => {
    if (!doctorsQuery.data || !allSchedulesReady || initializedScheduleKey === scheduleKey) return;
    const nextDays: DaysByDoctor = {};
    doctors.forEach((doctor, index) => { nextDays[doctor.doctor_id] = getDaysFromWorkdays(scheduleQueries[index]?.data, year, monthIndex); });
    setBaselineDaysByDoctor(nextDays);
    setPendingDaysByDoctor(nextDays);
    setInitializedScheduleKey(scheduleKey);
    setSaveError("");
    setLastSave(null);
  }, [allSchedulesReady, doctors, doctorsQuery.data, initializedScheduleKey, monthIndex, scheduleKey, scheduleQueries, year]);

  const calendarCells = useMemo(() => buildCalendarCells(year, monthIndex), [year, monthIndex]);
  const doctorIdsByDay = useMemo(() => {
    const byDay: Record<number, string[]> = {};
    doctors.forEach((doctor) => {
      (pendingDaysByDoctor[doctor.doctor_id] ?? []).forEach((day) => { byDay[day] = [...(byDay[day] ?? []), doctor.doctor_id]; });
    });
    return byDay;
  }, [doctors, pendingDaysByDoctor]);
  const workingDoctorsForDay = useMemo(() => selectedDay === null ? [] : doctors.filter((doctor) => doctorIdsByDay[selectedDay]?.includes(doctor.doctor_id)), [doctorIdsByDay, doctors, selectedDay]);
  const availableDoctorsForDay = useMemo(() => selectedDay === null ? [] : doctors.filter((doctor) => !doctorIdsByDay[selectedDay]?.includes(doctor.doctor_id)), [doctorIdsByDay, doctors, selectedDay]);
  const dirtyDoctorIds = useMemo(() => doctors.map((doctor) => doctor.doctor_id).filter((doctorId) => !sameDays(pendingDaysByDoctor[doctorId] ?? [], baselineDaysByDoctor[doctorId] ?? [])), [baselineDaysByDoctor, doctors, pendingDaysByDoctor]);
  const dirtyDoctors = useMemo(() => doctors.filter((doctor) => dirtyDoctorIds.includes(doctor.doctor_id)), [dirtyDoctorIds, doctors]);
  const dirtyDayCount = dirtyDoctorIds.reduce((total, doctorId) => {
    const pending = new Set(pendingDaysByDoctor[doctorId] ?? []);
    const baseline = new Set(baselineDaysByDoctor[doctorId] ?? []);
    return total + [...new Set([...pending, ...baseline])].filter((day) => pending.has(day) !== baseline.has(day)).length;
  }, 0);

  const saveMutation = useMutation<DoctorSaveOutcome[], Error>({
    mutationFn: async () => {
      const outcomes = await Promise.allSettled(dirtyDoctorIds.map(async (doctorId) => ({ doctorId, result: await scheduleApi.bulkSetMonth(doctorId, year, month, pendingDaysByDoctor[doctorId] ?? []) })));
      return outcomes.map((outcome, index) => outcome.status === "fulfilled" ? outcome.value : { doctorId: dirtyDoctorIds[index], error: outcome.reason?.response?.data?.detail ?? "Không thể lưu lịch bác sĩ này." });
    },
    onSuccess: (outcomes) => {
      const successfulIds = outcomes.filter((outcome) => outcome.result).map((outcome) => outcome.doctorId);
      setBaselineDaysByDoctor((current) => {
        const next = { ...current };
        successfulIds.forEach((doctorId) => { next[doctorId] = [...(pendingDaysByDoctor[doctorId] ?? [])]; });
        return next;
      });
      outcomes.forEach((outcome) => queryClient.invalidateQueries({ queryKey: ["schedule-overview", outcome.doctorId, year, month] }));
      setLastSave(outcomes);
      setSaveError(outcomes.some((outcome) => outcome.error) ? "Một số bác sĩ chưa lưu được lịch. Bạn có thể kiểm tra và lưu lại." : "");
    },
    onError: (error) => setSaveError(error.message || "Không thể lưu các thay đổi lịch làm việc."),
  });

  const updateDoctorDay = (doctorId: string, day: number, shouldAssign: boolean) => {
    setPendingDaysByDoctor((current) => {
      const existing = current[doctorId] ?? [];
      const nextDays = shouldAssign ? [...new Set([...existing, day])].sort((a, b) => a - b) : existing.filter((item) => item !== day);
      return { ...current, [doctorId]: nextDays };
    });
    setLastSave(null);
    setSaveError("");
  };

  const shiftMonth = (offset: number) => {
    setViewDate(new Date(year, monthIndex + offset, 1));
    setSelectedDay(null);
    setInitializedScheduleKey("");
    setBaselineDaysByDoctor({});
    setPendingDaysByDoctor({});
    setLastSave(null);
    setSaveError("");
  };

  const goToToday = () => {
    const current = new Date();
    setViewDate(new Date(current.getFullYear(), current.getMonth(), 1));
    setSelectedDay(current.getDate());
  };

  return (
    <div className="min-h-full bg-clinic-page font-sans text-clinic-ink">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 py-5 sm:px-6 lg:px-0">
        <section className="overflow-hidden rounded-2xl border border-clinic-border bg-white shadow-xs">
          <div className="flex flex-col gap-4 border-b border-clinic-border px-5 py-5 sm:px-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-clinic-blue text-white"><CalendarDays className="h-4 w-4" aria-hidden="true" /></div><h1 className="text-xl font-bold tracking-tight text-clinic-ink">Quản lý lịch làm việc bác sĩ</h1><span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />Đã đồng bộ</span></div><p className="mt-2 max-w-2xl text-sm leading-6 text-clinic-muted">Chọn ngày để xem bác sĩ làm việc, thêm hoặc xóa bác sĩ trực tiếp trong ngày, sau đó lưu tất cả thay đổi ở cuối trang.</p></div>
            <div className="shrink-0 rounded-xl border border-clinic-blue-border bg-blue-50/60 px-4 py-3 text-right"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-clinic-subtle">Kỳ làm việc</p><p className="mt-0.5 text-base font-bold text-clinic-blue">{formatMonth(year, month)}</p><p className="mt-0.5 text-[11px] text-clinic-muted">{doctors.length} bác sĩ đã được duyệt</p></div>
          </div>
        </section>

        {doctorsQuery.isLoading && <section className="flex items-center gap-3 rounded-xl border border-clinic-border bg-white px-5 py-4 text-sm text-clinic-muted shadow-xs" role="status"><Loader2 className="h-4 w-4 animate-spin text-clinic-blue" aria-hidden="true" />Đang tải danh sách bác sĩ đã được duyệt...</section>}
        {doctorsQuery.isError && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800" role="alert"><span className="inline-flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden="true" />Lỗi khi tải danh sách bác sĩ.</span><Button type="button" variant="link" onClick={() => doctorsQuery.refetch()} className="h-auto p-0 font-semibold text-rose-800">Thử lại</Button></section>}
        {!doctorsQuery.isLoading && !doctorsQuery.isError && doctors.length === 0 && <section className="rounded-xl border border-dashed border-clinic-border bg-white px-6 py-10 text-center shadow-xs"><p className="font-semibold text-clinic-ink">Chưa có bác sĩ đã được duyệt</p><p className="mt-1 text-sm text-clinic-muted">Danh sách lịch làm việc sẽ xuất hiện sau khi có bác sĩ được duyệt.</p></section>}

        {!doctorsQuery.isLoading && !doctorsQuery.isError && doctors.length > 0 && <>
          <section className="overflow-hidden rounded-2xl border border-clinic-border bg-white shadow-xs">
            <div className="flex flex-col gap-3 border-b border-clinic-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-clinic-subtle">Lịch làm việc</p><h2 className="mt-1 text-lg font-bold text-clinic-ink">Lịch làm việc tháng {month}/{year}</h2><p className="mt-0.5 text-xs text-clinic-muted">Bấm vào ngày để xem tên bác sĩ làm việc và cập nhật phân công.</p></div><div className="flex items-center gap-2"><Button type="button" variant="outline" size="icon" aria-label="Tháng trước" onClick={() => shiftMonth(-1)} className="h-10 w-10 text-clinic-muted hover:text-clinic-blue"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button><span className="min-w-24 text-center text-sm font-semibold text-clinic-ink">{formatMonth(year, month)}</span><Button type="button" variant="outline" size="icon" aria-label="Tháng sau" onClick={() => shiftMonth(1)} className="h-10 w-10 text-clinic-muted hover:text-clinic-blue"><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button><Button type="button" variant="outline" onClick={goToToday} className="h-10 text-xs font-semibold text-clinic-muted hover:text-clinic-blue">Hôm nay</Button></div></div>
            <div className="grid grid-cols-7 border-b border-clinic-border bg-slate-50/70">{WEEKDAY_LABELS.map((label, index) => <div key={label} className={`border-r border-clinic-border px-2 py-3 text-center last:border-r-0 ${index === 6 ? "bg-clinic-weekend text-rose-600" : "text-clinic-muted"}`}><p className="text-xs font-bold">{label}</p><p className="mt-0.5 text-[10px]">{WEEKDAY_FULL[index]}</p></div>)}</div>
            <div className="grid grid-cols-7">{calendarCells.map((day, index) => <CalendarDayCell key={`${year}-${monthIndex}-${day ?? `blank-${index}`}`} day={day} index={index} year={year} monthIndex={monthIndex} today={today} selectedForDetail={day !== null && selectedDay === day} doctorNames={day === null ? [] : (doctorIdsByDay[day] ?? []).map((doctorId) => doctors.find((doctor) => doctor.doctor_id === doctorId)?.full_name ?? "")} onSelect={setSelectedDay} />)}</div>
            <CalendarLegend />
          </section>

          {selectedDay !== null && <SelectedDayPanel selectedDay={selectedDay} year={year} monthIndex={monthIndex} today={today} workingDoctors={workingDoctorsForDay} availableDoctors={availableDoctorsForDay} isScheduleLoading={allSchedulesLoading} scheduleError={hasScheduleError} onAddDoctor={(doctorId) => updateDoctorDay(doctorId, selectedDay, true)} onRemoveDoctor={(doctorId) => updateDoctorDay(doctorId, selectedDay, false)} />}

          <BottomSaveBar dirtyDoctors={dirtyDoctors} dirtyDayCount={dirtyDayCount} month={month} year={year} isSaving={saveMutation.isPending} onSave={() => saveMutation.mutate()} />
          {saveError && <section className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert" aria-live="assertive"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /><div><p className="font-semibold">Không thể lưu tất cả thay đổi</p><p className="mt-0.5 text-xs text-rose-700">{saveError}</p></div></section>}
          {lastSave && <section className="rounded-xl border border-clinic-border bg-white px-4 py-3 shadow-xs" aria-live="polite"><div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" /><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-clinic-ink">Đã xử lý thay đổi lịch</p><div className="mt-1 space-y-1 text-xs text-clinic-muted">{lastSave.map((outcome) => <p key={outcome.doctorId} className={outcome.error ? "text-rose-700" : ""}>{doctors.find((doctor) => doctor.doctor_id === outcome.doctorId)?.full_name ?? "Bác sĩ"}: {outcome.error ?? "Đã lưu thành công"}</p>)}</div></div></div></section>}
        </>}
      </div>
    </div>
  );
}
