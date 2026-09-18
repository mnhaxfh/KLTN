import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Lightbulb,
  LockKeyhole,
  Moon,
  ScanSearch,
  SunMedium,
  Video,
} from "lucide-react";
import type { AppointmentOut, MedicalRecordSummaryOut } from "@app/api-client";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { api } from "../api";
import { createAppointmentApi, createScheduleApi, createMedicalRecordApi } from "@app/api-client";

const scheduleApi = createScheduleApi(api);
const appointmentApi = createAppointmentApi(api);
const medicalRecordApi = createMedicalRecordApi(api);

interface AvailableDate {
  date: string;
  has_available_slot: boolean;
}

interface AvailableTime {
  start_time: string;
  open_count: number;
}

interface AiRouteResult {
  summary?: string;
  risk?: string;
  pain?: string;
  priority?: string;
  riskPercent?: number;
  painPercent?: number;
  priorityPercent?: number;
}

interface BookingLocationState {
  twinId?: string;
  chatSessionId?: string;
  prefillReason?: string;
  chiefComplaint?: string;
  suggestedSpecialty?: string;
  urgencyLevel?: string;
  aiNote?: string;
  medicalRecordId?: string;
  aiResult?: AiRouteResult;
}

type DayPart = "morning" | "afternoon" | "evening";

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const VI_WEEKDAYS = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
const DAY_PART_META: Record<DayPart, { label: string; icon: typeof SunMedium }> = {
  morning: { label: "Buổi sáng", icon: SunMedium },
  afternoon: { label: "Buổi chiều", icon: SunMedium },
  evening: { label: "Buổi tối", icon: Moon },
};

function toLocalIso(value: Date | string) {
  if (typeof value === "string") {
    const dateOnly = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    if (dateOnly) return dateOnly;
  }

  const date = typeof value === "string" ? new Date(value) : value;
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function formatDisplayDate(iso: string | null, withYear = true) {
  if (!iso) return "Chưa chọn ngày";
  const date = new Date(`${iso}T00:00:00`);
  const suffix = withYear ? `/${date.getFullYear()}` : "";
  return `${VI_WEEKDAYS[date.getDay()]}, ${date.getDate()}/${date.getMonth() + 1}${suffix}`;
}

function formatTime(value: string) {
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }
  return value.slice(11, 16) || value;
}

function getDayPart(value: string): DayPart {
  const parsed = new Date(value);
  const hour = Number.isNaN(parsed.getTime()) ? Number(value.slice(11, 13)) : parsed.getHours();
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

function clampPercent(value: number | undefined, fallback: number) {
  return Math.min(100, Math.max(0, value ?? fallback));
}

function ProgressSteps({ hasAiResult, isReviewing }: { hasAiResult: boolean; isReviewing: boolean }) {
  return (
    <div aria-label="Tiến trình đặt lịch" className="flex flex-wrap items-center gap-2.5 sm:gap-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-primary">
        <span className="grid size-7 place-items-center rounded-full bg-primary text-xs text-primary-foreground shadow-sm">1</span>
        <span>Chọn ngày &amp; giờ</span>
      </div>
      <span className="hidden h-0.5 w-8 bg-emerald-400 sm:block" aria-hidden="true" />
      <div className={`flex items-center gap-2 text-sm font-semibold ${hasAiResult ? "text-emerald-600" : "text-muted-foreground"}`}>
        <span className={`grid size-7 place-items-center rounded-full text-xs ${hasAiResult ? "bg-emerald-500 text-white" : "border border-border bg-muted text-muted-foreground"}`}>
          {hasAiResult ? <Check className="size-4" aria-hidden="true" /> : "2"}
        </span>
        <span>Kết quả AI</span>
      </div>
      <span className="hidden h-0.5 w-8 bg-border sm:block" aria-hidden="true" />
      <div className={`flex items-center gap-2 text-sm ${isReviewing ? "font-semibold text-primary" : "text-muted-foreground"}`}>
        <span className={`grid size-7 place-items-center rounded-full text-xs ${isReviewing ? "bg-primary text-white" : "border border-border bg-muted text-muted-foreground"}`}>3</span>
        <span>Lý do khám</span>
      </div>
    </div>
  );
}

function CalendarGrid({
  viewMonth,
  selectedDate,
  today,
  availableDateSet,
  onSelectDate,
  onPreviousMonth,
  onNextMonth,
}: {
  viewMonth: Date;
  selectedDate: string | null;
  today: string;
  availableDateSet: Set<string>;
  onSelectDate: (date: string) => void;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
}) {
  const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
  const firstDayOffset = (new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1).getDay() + 6) % 7;

  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <Button type="button" variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={onPreviousMonth} aria-label="Tháng trước">
          <ChevronLeft className="size-4" />
        </Button>
        <span className="text-base font-bold text-foreground">
          Tháng {viewMonth.getMonth() + 1} {viewMonth.getFullYear()}
        </span>
        <Button type="button" variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={onNextMonth} aria-label="Tháng sau">
          <ChevronRight className="size-4" />
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day} className="py-2 text-center text-[10px] font-semibold text-muted-foreground">{day}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" aria-label="Lịch tháng">
        {Array.from({ length: firstDayOffset }).map((_, index) => <span key={`empty-${index}`} className="h-11" aria-hidden="true" />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const iso = toLocalIso(new Date(viewMonth.getFullYear(), viewMonth.getMonth(), day));
          const isPast = iso < today;
          const hasSlot = availableDateSet.has(iso);
          const isSelected = iso === selectedDate;
          const disabled = isPast || !hasSlot;

          return (
            <Button
              key={iso}
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled}
              onClick={() => onSelectDate(iso)}
              aria-label={`${day}/${viewMonth.getMonth() + 1}/${viewMonth.getFullYear()}${hasSlot ? ", có giờ trống" : ", không có giờ trống"}`}
              aria-pressed={isSelected}
              className={`relative h-11 w-full rounded-xl text-xs font-medium ${
                isSelected
                  ? "bg-primary text-primary-foreground shadow-md hover:bg-primary/90"
                  : isPast || !hasSlot
                    ? "cursor-not-allowed text-muted-foreground/35 hover:bg-transparent"
                    : "text-foreground hover:border hover:border-blue-200 hover:bg-blue-50"
              }`}
            >
              {day}
              {!disabled && !isSelected && <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />}
            </Button>
          );
        })}
      </div>
    </>
  );
}

function TimeSlotGroup({
  part,
  times,
  selectedTime,
  isPending,
  onSelect,
}: {
  part: DayPart;
  times: AvailableTime[];
  selectedTime: string | null;
  isPending: boolean;
  onSelect: (time: string) => void;
}) {
  const meta = DAY_PART_META[part];
  const Icon = meta.icon;

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        <Icon className={`size-3.5 ${part === "evening" ? "text-violet-500" : "text-amber-500"}`} aria-hidden="true" />
        {meta.label}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
        {times.map((time) => {
          const available = time.open_count > 0;
          const selected = time.start_time === selectedTime;
          return (
            <Button
              key={time.start_time}
              type="button"
              variant={selected ? "default" : "outline"}
              size="sm"
              disabled={!available || isPending}
              onClick={() => onSelect(time.start_time)}
              aria-label={`Chọn giờ ${formatTime(time.start_time)}`}
              aria-pressed={selected}
              className={`relative h-10 rounded-xl text-xs ${
                selected
                  ? "bg-primary text-primary-foreground shadow-md hover:bg-primary/90"
                  : available
                    ? "bg-background text-foreground hover:border-blue-300 hover:bg-blue-50"
                    : "cursor-not-allowed bg-muted/70 text-muted-foreground/45 line-through"
              }`}
            >
              {formatTime(time.start_time)}
              {available && <span className={`absolute right-1.5 top-1.5 size-1.5 rounded-full ${selected ? "bg-white" : "bg-emerald-500"}`} aria-hidden="true" />}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function AiAttachmentSection({
  attached,
  result,
  records,
  selectedRecordId,
  isLoadingRecords,
  onSelectRecord,
  onToggleAttached,
}: {
  attached: boolean;
  result: AiResultView;
  records: MedicalRecordSummaryOut[];
  selectedRecordId: string | null;
  isLoadingRecords: boolean;
  onSelectRecord: (recordId: string) => void;
  onToggleAttached: (attached: boolean) => void;
}) {
  const [isExpanded, setIsExpanded] = useState(true);

  return (
    <div className={`mt-3 overflow-hidden rounded-2xl border bg-card shadow-sm transition-all ${attached ? "border-emerald-300" : "border-border"}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-card border-b border-border/60">
        <div className="flex items-center gap-2.5">
          <span className={`grid size-7 place-items-center rounded-full text-xs font-bold ${attached ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground"}`}>
            2
          </span>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-foreground">Đính kèm kết quả AI dentAI</span>
              <span className="text-[10px] rounded-full bg-blue-50 text-blue-700 px-2 py-0.5 font-medium border border-blue-100">
                Tuỳ chọn
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {attached ? (result.caseId ? `Đang chọn: Ca khám #${result.caseId}` : "Đã chọn đính kèm") : "Không đính kèm kết quả"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleAttached(!attached)}
            className={`text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors ${
              attached ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "bg-muted text-muted-foreground hover:bg-muted/80"
            }`}
          >
            {attached ? "Đang bật" : "Bỏ chọn"}
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="text-muted-foreground hover:text-foreground p-1 text-xs"
            aria-label="Thu gọn hoặc mở rộng"
          >
            {isExpanded ? "▲" : "▼"}
          </button>
        </div>
      </div>

      {/* Body */}
      {isExpanded && (
        <div className="p-4 space-y-3 bg-card">
          {isLoadingRecords ? (
            <p className="text-xs text-muted-foreground animate-pulse py-2">Đang tải danh sách kết quả AI của bạn...</p>
          ) : records.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                Chọn kết quả chẩn đoán nha khoa bạn muốn gửi cho bác sĩ:
              </p>
              <div className="grid gap-2 sm:grid-cols-1">
                {records.map((rec) => {
                  const isSelected = attached && (rec.id as string) === selectedRecordId;
                  const dateStr = new Date(rec.created_at).toLocaleDateString("vi-VN", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  const meta = rec.ai_result_metadata as Record<string, any> | undefined;
                  const imgCount = meta?.images?.length ?? 0;

                  return (
                    <button
                      key={rec.id as string}
                      type="button"
                      onClick={() => {
                        onSelectRecord(rec.id as string);
                        onToggleAttached(true);
                      }}
                      className={`w-full flex items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                        isSelected
                          ? "border-emerald-500 bg-emerald-50/50 shadow-sm"
                          : "border-border bg-card hover:bg-slate-50/80 hover:border-slate-300"
                      }`}
                    >
                      <div className="mt-0.5">
                        {isSelected ? (
                          <CheckCircle2 className="size-5 text-emerald-600 shrink-0" />
                        ) : (
                          <div className="size-5 rounded-full border border-border bg-muted/50" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-foreground">
                              🦷 Ca #{rec.dental_case_id ?? "Nha khoa"}
                            </span>
                            <span className="text-[10px] bg-indigo-50 text-indigo-700 font-semibold px-2 py-0.5 rounded-full border border-indigo-100">
                              dentAI
                            </span>
                          </div>
                          <span className="text-[10px] text-muted-foreground">{dateStr}</span>
                        </div>

                        <p className="mt-1 text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {rec.ai_diagnosis_text || "Kết quả phân tích răng & viêm nướu từ dentAI"}
                        </p>

                        <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
                          {imgCount > 0 && <span>📷 {imgCount} ảnh phân tích</span>}
                          {isSelected && <span className="font-semibold text-emerald-700">✓ Đã chọn đính kèm</span>}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Option: Không đính kèm */}
              <button
                type="button"
                onClick={() => onToggleAttached(false)}
                className={`w-full flex items-center gap-3 rounded-xl border p-2.5 text-left text-xs transition-colors ${
                  !attached ? "border-primary bg-primary/5 font-semibold text-primary" : "border-border text-muted-foreground hover:bg-muted/40"
                }`}
              >
                <div className="size-4 rounded-full border border-border flex items-center justify-center">
                  {!attached && <span className="size-2 rounded-full bg-primary" />}
                </div>
                <span>Không đính kèm kết quả AI nào (chỉ khám tư vấn)</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Chưa tìm thấy ca chẩn đoán nha khoa nào từ dentAI trên tài khoản của bạn.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleAttached(!attached)}
                  className={`text-xs px-3 py-1.5 rounded-lg border font-medium ${attached ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-card text-foreground border-border"}`}
                >
                  {attached ? "Đã bật ghi chú AI" : "Bật ghi chú AI mặc định"}
                </button>
              </div>
            </div>
          )}

          {attached && (
            <div className="mt-3 pt-3 border-t border-border">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">
                Các chỉ số AI tóm tắt
              </p>
              <div className="grid max-w-xl grid-cols-3 gap-2" aria-label="Các chỉ số phân tích AI từ dentAI">
                {[
                  ["Nguy cơ", result.risk, result.riskPercent],
                  ["Đau", result.pain, result.painPercent],
                  ["Ưu tiên", result.priority, result.priorityPercent],
                ].map(([label, value, percent]) => (
                  <div key={String(label)} className="min-w-0">
                    <div className="flex justify-between gap-1 text-[9px] leading-tight text-muted-foreground">
                      <span>{label}</span><strong className="text-foreground">{value}</strong>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ReasonSection({ reason, open, onChange, onToggle }: { reason: string; open: boolean; onChange: (value: string) => void; onToggle: () => void }) {
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        aria-expanded={open}
        onClick={onToggle}
        className="mt-3 h-auto min-h-[72px] w-full items-start justify-start rounded-2xl border border-border bg-card px-4 py-3 text-left shadow-sm hover:bg-card"
      >
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-bold text-muted-foreground">3</span>
        <span className="ml-3 min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            Lý do khám
            <span className="text-[10px] font-normal text-muted-foreground">tuỳ chọn</span>
          </span>
          <span className="mt-1 block text-[11px] text-muted-foreground">Thêm mô tả giúp bác sĩ chuẩn bị trước buổi khám</span>
        </span>
        <span className="ml-2 shrink-0 pt-1 text-xs font-semibold text-blue-600">{open ? "Thu gọn" : "Thay đổi"}</span>
      </Button>
      {open && (
        <div className="mx-4 mt-3 pl-10">
          <Textarea
            aria-label="Lý do khám"
            value={reason}
            onChange={(event) => onChange(event.target.value)}
            placeholder="Mô tả triệu chứng, thời gian xuất hiện và điều bạn muốn trao đổi với bác sĩ..."
            rows={5}
            className="min-h-36 resize-y rounded-xl border-border bg-card px-3.5 py-3 text-sm leading-relaxed shadow-sm placeholder:text-muted-foreground/70 focus-visible:ring-2"
          />
          <p className="mt-1.5 text-right text-[11px] text-muted-foreground">Thông tin này giúp bác sĩ chuẩn bị tốt hơn.</p>
        </div>
      )}
    </>
  );
}

type AiResultView = {
  summary: string;
  caseId?: number;
  risk: string;
  pain: string;
  priority: string;
  riskPercent: number;
  painPercent: number;
  priorityPercent: number;
};

function AppointmentSummary({
  selectedDate,
  selectedTime,
  aiAttached,
  aiResult,
  isPending,
  error,
  onConfirm,
  onBack,
  summaryRef,
}: {
  selectedDate: string | null;
  selectedTime: string | null;
  aiAttached: boolean;
  aiResult: AiResultView;
  isPending: boolean;
  error: boolean;
  onConfirm: () => void;
  onBack: () => void;
  summaryRef: RefObject<HTMLElement | null>;
}) {
  const date = formatDisplayDate(selectedDate);
  const hasSelection = Boolean(selectedDate && selectedTime);

  return (
    <aside ref={summaryRef} tabIndex={-1} aria-label="Tóm tắt lịch hẹn" className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm outline-none lg:sticky lg:top-4">
      <div className="bg-gradient-to-br from-blue-600 to-indigo-600 p-5 text-white">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/15 text-sm font-bold">BS</span>
          <div className="min-w-0">
            <p className="text-sm font-bold">Bác sĩ sẽ được hệ thống sắp xếp</p>
            <p className="mt-1 text-[10px] text-blue-100">Phù hợp với kết quả dentAI · Nha khoa tổng quát</p>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px]"><span className="text-amber-300">★★★★★</span><span>Chờ phân công</span></div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-emerald-100"><span className="size-1.5 rounded-full bg-emerald-300" />Trực tuyến 24/7 · Video Call HD</div>
      </div>
      <div className="space-y-4 p-5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Chi tiết lịch hẹn</p>
        <div className="space-y-3">
          <SummaryDetail icon={<CalendarDays className="size-4" />} label="Ngày" value={date} />
          <SummaryDetail icon={<Clock3 className="size-4" />} label="Giờ" value={selectedTime ? `${formatTime(selectedTime)} · 20 phút` : "Chưa chọn giờ"} />
          <SummaryDetail icon={<ScanSearch className="size-4" />} label="Kết quả AI từ dentAI" value={aiAttached ? (aiResult.caseId ? `Ca #${aiResult.caseId} — ${aiResult.summary}` : aiResult.summary) : "Không đính kèm"} />
          <SummaryDetail icon={<Video className="size-4" />} label="Hình thức" value="Video Call HD" />
        </div>
        <div className="border-t border-border" />
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-800">
          <Lightbulb className="mr-1 inline size-3.5 align-[-3px]" />Link khám sẽ được gửi qua SMS &amp; Email 15 phút trước giờ hẹn.
        </div>
        {error && (
          <div role="alert" className="flex gap-2 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
            <AlertCircle className="size-4 shrink-0" />Giờ này vừa hết chỗ — vui lòng chọn giờ khác.
          </div>
        )}
        <Button type="button" disabled={!hasSelection || isPending} onClick={onConfirm} className="h-12 w-full rounded-xl bg-primary font-bold shadow-md hover:bg-primary/90">
          <Check className="size-4" />{isPending ? "Đang xác nhận..." : "Xác nhận đặt lịch"}
        </Button>
        <Button type="button" variant="ghost" onClick={onBack} className="h-7 w-full text-xs text-muted-foreground hover:bg-transparent hover:text-primary">Quay lại danh sách</Button>
        <div className="border-t border-border pt-3 text-center text-[10px] text-muted-foreground"><LockKeyhole className="mr-1 inline size-3 align-[-2px]" />Dữ liệu mã hóa &amp; bảo mật theo chuẩn HIPAA</div>
      </div>
    </aside>
  );
}

function SummaryDetail({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-primary">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] text-muted-foreground">{label}</p>
        <p className="mt-0.5 break-words text-xs font-semibold text-foreground">{value}</p>
      </div>
    </div>
  );
}

export default function BookAppointmentPage() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const dentalCaseIdParam = searchParams.get("dental_case_id");

  const routeState = (location.state ?? {}) as BookingLocationState;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const summaryRef = useRef<HTMLElement>(null);

  const [viewMonth, setViewMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [reason, setReason] = useState(routeState.prefillReason ?? routeState.chiefComplaint ?? "");
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(routeState.medicalRecordId ?? null);
  const [isAiAttached, setIsAiAttached] = useState(Boolean(dentalCaseIdParam || routeState.aiNote || routeState.chiefComplaint || routeState.medicalRecordId || routeState.aiResult));
  const [isReasonOpen, setIsReasonOpen] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [selectionError, setSelectionError] = useState(false);
  const [bookedDoctor, setBookedDoctor] = useState<string | null>(null);

  const today = toLocalIso(new Date());
  const fromDate = toLocalIso(new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1));
  const toDate = toLocalIso(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0));

  // Tải hồ sơ bệnh án của bệnh nhân (bao gồm kết quả đẩy từ dentAI)
  const { data: medicalRecords, isLoading: isLoadingRecords } = useQuery({
    queryKey: ["patient-medical-records"],
    queryFn: () => medicalRecordApi.list() as Promise<MedicalRecordSummaryOut[]>,
  });

  const dentAiRecords = useMemo(() => {
    return (medicalRecords ?? []).filter(
      (r) => r.source === "dentai" || r.dental_case_id != null || r.ai_diagnosis_text != null
    );
  }, [medicalRecords]);

  // Auto-select ca khám dentAI tương ứng khi mở trang
  useEffect(() => {
    if (!dentAiRecords.length) return;

    // 1. Ưu tiên khớp dental_case_id từ query param (chuyển từ dentAI sang)
    if (dentalCaseIdParam) {
      const matched = dentAiRecords.find((r) => String(r.dental_case_id) === String(dentalCaseIdParam));
      if (matched) {
        setSelectedRecordId(matched.id as string);
        setIsAiAttached(true);
        return;
      }
    }

    // 2. Nếu đã có selectedRecordId và tồn tại trong danh sách thì giữ nguyên
    if (selectedRecordId && dentAiRecords.some((r) => (r.id as string) === selectedRecordId)) {
      return;
    }

    // 3. Mặc định chọn ca dentAI mới nhất nếu bệnh nhân chưa chọn
    if (!routeState.aiResult && dentAiRecords.length > 0) {
      setSelectedRecordId(dentAiRecords[0].id as string);
      setIsAiAttached(true);
    }
  }, [dentAiRecords, dentalCaseIdParam]);

  const selectedDentAiRecord = useMemo(() => {
    return dentAiRecords.find((r) => (r.id as string) === selectedRecordId) ?? null;
  }, [dentAiRecords, selectedRecordId]);

  const { data: availableDates } = useQuery({
    queryKey: ["available-dates", fromDate, toDate],
    queryFn: () => scheduleApi.getAvailableDates(fromDate, toDate) as Promise<AvailableDate[]>,
  });

  const availableDateSet = useMemo(
    () => new Set((availableDates ?? []).filter((date) => date.has_available_slot).map((date) => toLocalIso(date.date))),
    [availableDates],
  );

  useEffect(() => {
    if (selectedDate || !availableDates?.length) return;
    const firstAvailable = availableDates
      .filter((date) => date.has_available_slot)
      .map((date) => toLocalIso(date.date))
      .filter((date) => date >= today)
      .sort()[0];
    if (firstAvailable) setSelectedDate(firstAvailable);
  }, [availableDates, selectedDate, today]);

  const { data: times, isLoading: isLoadingTimes, refetch: refetchTimes } = useQuery({
    queryKey: ["available-times", selectedDate],
    queryFn: () => scheduleApi.getAvailableTimes(selectedDate!) as Promise<AvailableTime[]>,
    enabled: Boolean(selectedDate),
  });

  const groupedTimes = useMemo(() => {
    const groups: Record<DayPart, AvailableTime[]> = { morning: [], afternoon: [], evening: [] };
    (times ?? []).forEach((time) => groups[getDayPart(time.start_time)].push(time));
    return groups;
  }, [times]);

  const aiResult = useMemo<AiResultView>(() => {
    // Nếu có ca dentAI thực tế được chọn từ danh sách hồ sơ
    if (selectedDentAiRecord) {
      const meta = selectedDentAiRecord.ai_result_metadata as Record<string, any> | undefined;
      const summary = selectedDentAiRecord.ai_diagnosis_text ?? (selectedDentAiRecord.dental_case_id ? `Ca khám #${selectedDentAiRecord.dental_case_id} từ dentAI` : "Kết quả phân tích từ dentAI");

      let maxMgi = 0;
      if (meta?.images && Array.isArray(meta.images)) {
        for (const img of meta.images) {
          if (img.detections && Array.isArray(img.detections)) {
            for (const d of img.detections) {
              if (typeof d.mgi_level === "number" && d.mgi_level > maxMgi) {
                maxMgi = d.mgi_level;
              }
            }
          }
        }
      }

      const isHighRisk = maxMgi >= 3;
      const isMediumRisk = maxMgi === 2;

      return {
        summary: summary.length > 100 ? `${summary.slice(0, 97)}...` : summary,
        caseId: selectedDentAiRecord.dental_case_id ?? undefined,
        risk: isHighRisk ? "Cao (MGI 3-4)" : isMediumRisk ? "Trung bình (MGI 2)" : "Nhẹ (MGI 0-1)",
        pain: isHighRisk ? "Nặng" : isMediumRisk ? "Trung bình" : "Nhẹ",
        priority: isHighRisk ? "24h" : "48h",
        riskPercent: isHighRisk ? 85 : isMediumRisk ? 60 : 30,
        painPercent: isHighRisk ? 75 : isMediumRisk ? 45 : 20,
        priorityPercent: isHighRisk ? 90 : 70,
      };
    }

    const rawUrgency = routeState.urgencyLevel?.toLowerCase();
    const urgent = rawUrgency === "urgent" || rawUrgency === "high";
    const summary = routeState.aiResult?.summary ?? routeState.aiNote ?? routeState.chiefComplaint ?? "Kết quả phân tích từ dentAI";
    return {
      summary: summary.length > 100 ? `${summary.slice(0, 97)}...` : summary,
      caseId: undefined,
      risk: routeState.aiResult?.risk ?? (urgent ? "Cao" : "Trung bình"),
      pain: routeState.aiResult?.pain ?? "Nhẹ",
      priority: routeState.aiResult?.priority ?? (urgent ? "24h" : "48h"),
      riskPercent: clampPercent(routeState.aiResult?.riskPercent, urgent ? 86 : 62),
      painPercent: clampPercent(routeState.aiResult?.painPercent, 34),
      priorityPercent: clampPercent(routeState.aiResult?.priorityPercent, urgent ? 88 : 78),
    };
  }, [selectedDentAiRecord, routeState.aiNote, routeState.aiResult, routeState.chiefComplaint, routeState.urgencyLevel]);

  const book = useMutation({
    mutationFn: (scheduledAt: string) => appointmentApi.create({
      scheduled_at: scheduledAt,
      reason: reason.trim() || undefined,
      chat_session_id: routeState.chatSessionId ?? undefined,
      twin_id: routeState.twinId ?? undefined,
      medical_record_id: isAiAttached ? (selectedRecordId ?? routeState.medicalRecordId ?? undefined) : undefined,
    } as never),
    onSuccess: (appointment) => {
      queryClient.invalidateQueries({ queryKey: ["available-times", selectedDate] });
      queryClient.invalidateQueries({ queryKey: ["available-dates"] });
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      const result = appointment as AppointmentOut & { doctor_name?: string };
      setBookedDoctor(result.doctor_name ?? result.doctor_id ?? "bác sĩ");
    },
    onError: () => {
      refetchTimes();
    },
  });

  if (bookedDoctor) {
    return (
      <div className="mx-auto mt-12 max-w-md space-y-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-100 text-3xl">✓</div>
        <h2 className="text-xl font-bold text-foreground">Đặt lịch thành công!</h2>
        <p className="text-sm text-muted-foreground">Hệ thống đã sắp xếp bác sĩ cho bạn. {bookedDoctor !== "bác sĩ" && <span className="font-semibold text-primary">Bác sĩ phụ trách: {bookedDoctor}</span>}</p>
        <p className="text-xs text-muted-foreground">Lịch hẹn ở trạng thái <strong>Chờ xác nhận</strong> — lễ tân/bác sĩ sẽ xác nhận sớm.</p>
        <Button type="button" onClick={() => navigate("/appointments")} className="rounded-xl">Xem lịch hẹn của tôi</Button>
      </div>
    );
  }

  const selectedDateLabel = formatDisplayDate(selectedDate, false);
  const handleSelectDate = (date: string) => {
    setSelectedDate(date);
    setSelectedTime(null);
    setSelectionError(false);
    setIsReviewing(false);
  };
  const handleConfirm = () => {
    if (!selectedTime) {
      setSelectionError(true);
      return;
    }
    book.mutate(selectedTime);
  };
  const handleNext = () => {
    if (!selectedDate || !selectedTime) {
      setSelectionError(true);
      return;
    }
    setIsReviewing(true);
    summaryRef.current?.focus();
  };

  return (
    <div className="min-h-full bg-slate-50/80">
      <div className="mx-auto w-full max-w-6xl px-1 py-2 sm:px-2 lg:py-4">
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Khám bệnh trực tuyến · Lịch hẹn mới</div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Đặt lịch khám</h1>
        <p className="mt-1 text-sm text-muted-foreground">Chọn giờ phù hợp — hệ thống sẽ kết nối bác sĩ cho bạn</p>
        <div className="my-5"><ProgressSteps hasAiResult={isAiAttached} isReviewing={isReviewing || isReasonOpen} /></div>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0">
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <div className="flex items-center gap-3 text-base font-bold text-foreground"><span className="grid size-7 place-items-center rounded-full bg-primary text-xs text-primary-foreground">1</span>Chọn ngày &amp; giờ khám</div>
              <div className="mt-4"><CalendarGrid viewMonth={viewMonth} selectedDate={selectedDate} today={today} availableDateSet={availableDateSet} onSelectDate={handleSelectDate} onPreviousMonth={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))} onNextMonth={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))} /></div>
              <div className="mt-6 flex items-center justify-between gap-3"><h2 className="text-base font-bold text-foreground">Giờ khám — {selectedDateLabel}</h2><span className="rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">Còn {(times ?? []).filter((time) => time.open_count > 0).length} khung trống</span></div>
              {isLoadingTimes && <p className="mt-4 text-sm text-muted-foreground">Đang tải giờ trống...</p>}
              {!isLoadingTimes && selectedDate && times?.length === 0 && <p className="mt-4 rounded-xl bg-muted p-3 text-sm text-muted-foreground">Không có giờ trống trong ngày này.</p>}
              {!isLoadingTimes && !selectedDate && <p className="mt-4 rounded-xl bg-muted p-3 text-sm text-muted-foreground">Chọn một ngày có chấm xanh để xem giờ trống.</p>}
              {selectedDate && times && times.length > 0 && (Object.keys(groupedTimes) as DayPart[]).map((part) => groupedTimes[part].length > 0 && <TimeSlotGroup key={part} part={part} times={groupedTimes[part]} selectedTime={selectedTime} isPending={book.isPending} onSelect={(time) => { setSelectedTime(time); setSelectionError(false); }} />)}
              {selectedDate && selectedTime && <div className="mt-4 flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-blue-900"><span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary text-white"><Clock3 className="size-4" /></span><div><p className="text-xs font-bold">Đã chọn: {formatDisplayDate(selectedDate)}</p><p className="mt-0.5 text-[10px] text-blue-700">Khung giờ {formatTime(selectedTime)} — 20 phút · UTC+07:00 (Hà Nội)</p></div></div>}
              {selectionError && <p className="mt-3 flex items-center gap-2 text-xs text-destructive"><CircleHelp className="size-4" />Vui lòng chọn ngày và giờ trước khi tiếp tục.</p>}
              <Button type="button" onClick={handleNext} disabled={book.isPending} className="mt-4 h-12 w-full rounded-xl font-bold shadow-sm">Tiếp theo <span aria-hidden="true">→</span></Button>
            </div>
            <AiAttachmentSection
              attached={isAiAttached}
              result={aiResult}
              records={dentAiRecords}
              selectedRecordId={selectedRecordId}
              isLoadingRecords={isLoadingRecords}
              onSelectRecord={(recordId) => setSelectedRecordId(recordId)}
              onToggleAttached={(attached) => setIsAiAttached(attached)}
            />
            <ReasonSection reason={reason} open={isReasonOpen} onChange={setReason} onToggle={() => setIsReasonOpen((value) => !value)} />
          </section>

          <AppointmentSummary selectedDate={selectedDate} selectedTime={selectedTime} aiAttached={isAiAttached} aiResult={aiResult} isPending={book.isPending} error={book.isError} onConfirm={handleConfirm} onBack={() => navigate("/appointments")} summaryRef={summaryRef} />
        </div>
      </div>
    </div>
  );
}
