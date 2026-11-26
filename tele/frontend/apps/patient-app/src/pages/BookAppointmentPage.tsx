import { captureTeleSessionOwner } from "@app/api-client";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  AuthenticatedImage,
  Badge,
  Button,
  Calendar,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Dropdown,
  Input,
  Message,
  ProgressBar,
  Skeleton,
  Textarea,
  Disclosure,
  RefreshCw,
  Check,
  CheckCircle2,
  CalendarDays,
  Clock,
  UserRound,
  X,
  formatVietnamTime,
  useUI,
} from "@app/ui";
import type {
  AppointmentOut,
  MedicalRecordSummaryOut,
  AiPreviewResponse,
  AppointmentCreate,
  BookingDoctorProfileOut,
  BookingSlotOut,
} from "@app/api-client";
import { api } from "../api";
import {
  createAppointmentApi,
  createScheduleApi,
  createMedicalRecordApi,
  useAuthStore,
} from "@app/api-client";
import {
  completeBookingRequest,
  getBookingRequestKey,
} from "../lib/bookingRequest";
import "./BookAppointmentPage.css";

const BOOKING_SUMMARY_DIALOG_ID = "booking-summary-dialog";
const REQUIRED_MARK = <span aria-hidden="true" className="text-danger"> *</span>;
const SLOT_NO_LONGER_AVAILABLE = "Khung giờ đã chọn không còn có thể đặt. Vui lòng chọn một giờ khác.";

const scheduleApi = createScheduleApi(api);
const appointmentApi = createAppointmentApi(api);
const medicalRecordApi = createMedicalRecordApi(api);

type GingivitisDetection = {
  tooth_fdi: string;
  mgi_level: number;
  match_score?: number | null;
};

const MGI_LABELS: Record<number, string> = {
  0: "Bình thường",
  1: "Viêm nhẹ",
  2: "Viêm vừa",
  3: "Viêm nặng",
  4: "Viêm rất nặng",
};

const FDI_ORDER = [
  "13",
  "12",
  "11",
  "21",
  "22",
  "23",
  "43",
  "42",
  "41",
  "31",
  "32",
  "33",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isGingivitisDetection(value: unknown): value is Omit<
  GingivitisDetection,
  "tooth_fdi"
> & {
  tooth_fdi: string | number;
} {
  if (!isRecord(value)) return false;
  return (
    (typeof value.tooth_fdi === "string" ||
      typeof value.tooth_fdi === "number") &&
    typeof value.mgi_level === "number"
  );
}

function getGingivitisDetections(metadata: unknown): GingivitisDetection[] {
  if (!isRecord(metadata) || !Array.isArray(metadata.images)) return [];

  const detections = metadata.images.flatMap((image) => {
    if (!isRecord(image) || !Array.isArray(image.detections)) return [];
    return image.detections.filter(isGingivitisDetection).map((detection) => ({
      tooth_fdi: String(detection.tooth_fdi),
      mgi_level: detection.mgi_level,
      match_score: detection.match_score,
    }));
  });

  const byTooth = new Map<string, GingivitisDetection>();
  for (const detection of detections) {
    const current = byTooth.get(detection.tooth_fdi);
    const hasHigherSeverity =
      !current || detection.mgi_level > current.mgi_level;
    const hasHigherMatch =
      current &&
      detection.mgi_level === current.mgi_level &&
      typeof detection.match_score === "number" &&
      (typeof current.match_score !== "number" ||
        detection.match_score > current.match_score);

    if (hasHigherSeverity || hasHigherMatch)
      byTooth.set(detection.tooth_fdi, detection);
  }

  return [...byTooth.values()].sort((a, b) => {
    const indexA = FDI_ORDER.indexOf(a.tooth_fdi);
    const indexB = FDI_ORDER.indexOf(b.tooth_fdi);
    if (indexA !== -1 && indexB !== -1) return indexA - indexB;
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    return a.tooth_fdi.localeCompare(b.tooth_fdi, "vi");
  });
}

function getMgiTone(level: number) {
  if (level >= 3) return "border-danger/25 bg-danger/10 text-danger";
  if (level === 2) return "border-warning/25 bg-warning/10 text-foreground";
  if (level === 1) return "border-success/25 bg-success/10 text-foreground";
  return "border-border bg-muted text-muted-foreground";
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
interface AiResultView {
  summary: string;
  caseId?: number | string | null;
  risk: string;
  pain: string;
  priority: string;
  riskPercent: number;
  painPercent: number;
  priorityPercent: number;
}

type DayPart = "morning" | "afternoon" | "evening";

const VI_WEEKDAYS = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];
const DAY_PART_META: Record<DayPart, { label: string }> = {
  morning: { label: "Sáng" },
  afternoon: { label: "Chiều" },
  evening: { label: "Tối" },
};

function toLocalIso(value: Date | string) {
  if (typeof value === "string") {
    const dateOnly = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    if (dateOnly) return dateOnly;
  }

  const date = typeof value === "string" ? new Date(value) : value;
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function formatDisplayDate(iso: string | null, withYear = true) {
  if (!iso) return "Chưa chọn ngày";
  const date = new Date(`${iso}T00:00:00`);
  const suffix = withYear ? `/${date.getFullYear()}` : "";
  return `${VI_WEEKDAYS[date.getDay()]}, ${date.getDate()}/${date.getMonth() + 1}${suffix}`;
}

function formatTime(value: string) {
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) return formatVietnamTime(parsed);
  return value.slice(11, 16) || value;
}

function getDayPart(value: string): DayPart {
  const parsed = new Date(value);
  const hour = Number.isNaN(parsed.getTime())
    ? Number(value.slice(11, 13))
    : Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(parsed),
    );
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

function clampPercent(value: number | undefined, fallback: number) {
  return Math.min(100, Math.max(0, value ?? fallback));
}

const SLOT_REASONS: Record<string, string> = {
  booked: "Đã có lịch hẹn",
  reserved: "Đang được giữ chỗ",
  blocked: "Không nhận lịch",
  too_soon: "Chưa đủ 5 phút",
  past: "Đã qua giờ",
};

function unavailableReason(slot: BookingSlotOut, earliest: number | null) {
  if (!slot.can_book) return slot.unavailable_reason ?? "blocked";
  if (earliest === null || new Date(slot.start_time).getTime() < earliest)
    return "too_soon";
  return null;
}

const CalendarGrid = memo(function CalendarGrid({
  viewMonth,
  selectedDate,
  today,
  availableDateSet,
  fullDateSet,
  disabled,
  onSelectDate,
  onMonthChange,
}: {
  viewMonth: Date;
  selectedDate: string | null;
  today: string;
  availableDateSet: Set<string>;
  fullDateSet: Set<string>;
  disabled: boolean;
  onSelectDate: (date: string) => void;
  onMonthChange: (date: Date) => void;
}) {
  const days = new Date(
    viewMonth.getFullYear(),
    viewMonth.getMonth() + 1,
    0,
  ).getDate();
  const disabledDates = Array.from(
    { length: days },
    (_, i) => new Date(viewMonth.getFullYear(), viewMonth.getMonth(), i + 1),
  ).filter((date) => !availableDateSet.has(toLocalIso(date)));
  return (
    <Calendar
      inline
      aria-label="Lịch tháng"
      value={selectedDate ? new Date(`${selectedDate}T00:00:00`) : null}
      viewDate={viewMonth}
      minDate={new Date(`${today}T00:00:00`)}
      disabledDates={disabledDates}
      disabled={disabled}
      showOtherMonths={false}
      selectOtherMonths={false}
      onViewDateChange={(event) => {
        if (
          event.value.getFullYear() !== viewMonth.getFullYear() ||
          event.value.getMonth() !== viewMonth.getMonth()
        )
          onMonthChange(event.value);
      }}
      onChange={(event) => {
        if (event.value) onSelectDate(toLocalIso(event.value));
      }}
      dateTemplate={(date) => {
        const iso = toLocalIso(new Date(date.year, date.month, date.day));
        const hasSlot = availableDateSet.has(iso);
        const isFull = fullDateSet.has(iso);
        const status = hasSlot ? "có giờ trống" : isFull ? "có lịch làm việc, hết giờ trống" : "không có giờ trống";
        return (
          <span
            aria-label={`${date.day}/${date.month + 1}/${date.year}, ${status}`}
            className="flex flex-col items-center gap-1"
          >
            <span>{date.day}</span>
            {(hasSlot || isFull) && (
              <span aria-hidden className={`booking-day-dot${isFull ? " booking-day-dot-full" : ""}`} />
            )}
          </span>
        );
      }}
      className="booking-calendar w-full"
    />
  );
});

function TimeSlots({
  times,
  selectedTime,
  isPending,
  isLoading,
  selectedDate,
  hasDoctor,
  earliest,
  onSelect,
  nextAvailableDate,
  onSelectDate,
}: {
  times: BookingSlotOut[] | undefined;
  selectedTime: string | null;
  isPending: boolean;
  isLoading: boolean;
  selectedDate: string | null;
  hasDoctor: boolean;
  earliest: number | null;
  onSelect: (time: string) => void;
  nextAvailableDate?: string;
  onSelectDate: (date: string) => void;
}) {
  // Only presentation is filtered; availability and selection use the original guard.
  const available = (times ?? []).filter((time) => !unavailableReason(time, earliest));
  const unavailable = (times ?? []).filter((time) => unavailableReason(time, earliest));
  const first = [...available].sort((a, b) => a.start_time.localeCompare(b.start_time))[0];

  return (
    <div className="booking-time-body">
      <div className={`booking-slot-scroll ${available.length <= 12 ? "booking-slot-scroll-short" : ""}`}>
        {!selectedDate || !hasDoctor ? (
          <p className="text-sm text-muted-foreground">
            {selectedDate ? "Chọn bác sĩ để xem giờ trống." : hasDoctor ? "Chọn ngày còn giờ trên lịch." : "Chọn bác sĩ và ngày để xem giờ trống."}
          </p>
        ) : isLoading ? (
          <div aria-busy aria-label="Đang tải giờ trống" className="booking-slot-grid">
            {Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-11" />)}
          </div>
        ) : (
          <>
            {first ? (
              <Button type="button" variant="outline" disabled={isPending}
                onClick={() => onSelect(first.start_time)} className="mb-3 h-auto min-h-11 whitespace-normal px-3">
                Sớm nhất: {formatTime(first.start_time)}
              </Button>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Ngày đã chọn không còn giờ trống.</p>
                {nextAvailableDate && <Button type="button" variant="outline" disabled={isPending}
                  className="h-auto min-h-11 whitespace-normal" onClick={() => onSelectDate(nextAvailableDate)}>
                  Xem {formatDisplayDate(nextAvailableDate, false)}
                </Button>}
              </div>
            )}
            <div className="booking-slot-groups">
              {(Object.keys(DAY_PART_META) as DayPart[]).map((part) => {
                const items = available.filter((time) => getDayPart(time.start_time) === part);
                if (!items.length) return null;
                return (
                  <section key={part} className="space-y-2">
                    <h3 className="booking-session-label">{DAY_PART_META[part].label}</h3>
                    <div className="booking-slot-grid">
                      {items.map((time) => (
                        <Button key={time.start_time} type="button" variant="outline"
                          disabled={isPending} onClick={() => onSelect(time.start_time)}
                          aria-label={`${formatTime(time.start_time)}, còn trống`}
                          aria-pressed={selectedTime === time.start_time}
                          className="booking-slot-button min-h-11 px-1">
                          {formatTime(time.start_time)}
                          {selectedTime === time.start_time && <Check size={16} aria-hidden />}
                        </Button>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
            {unavailable.length > 0 && (
              <Disclosure label={`Hiện khung giờ không khả dụng (${unavailable.length})`} className="mt-3">
                <div className="booking-slot-grid">
                  {unavailable.map((time) => {
                    const reason = SLOT_REASONS[unavailableReason(time, earliest)!];
                    return <Button key={time.start_time} type="button" variant="ghost" disabled
                      title={reason} aria-label={`${formatTime(time.start_time)}, ${reason}`}
                      className="booking-slot-button min-h-11 px-1 text-muted-foreground">
                      {formatTime(time.start_time)}
                    </Button>;
                  })}
                </div>
              </Disclosure>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function GingivitisDetectionList({
  detections,
}: {
  detections: GingivitisDetection[];
}) {
  return (
    <section
      aria-label="Kết quả chẩn đoán viêm lợi theo răng"
      className="space-y-3"
    >
      <h3 className="text-sm font-semibold">Chẩn đoán viêm lợi theo răng</h3>
      {!detections.length ? (
        <p className="text-sm text-muted-foreground">
          Không phát hiện viêm lợi trên dữ liệu đã phân tích.
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {detections.map((d) => (
            <div
              key={d.tooth_fdi}
              className={`rounded-lg border p-3 ${getMgiTone(d.mgi_level)}`}
            >
              <p className="text-sm font-semibold">
                Răng {d.tooth_fdi} · MGI {d.mgi_level}
              </p>
              <p className="mt-1 text-xs">
                {MGI_LABELS[d.mgi_level] ?? `Mức độ MGI ${d.mgi_level}`}
                {typeof d.match_score === "number"
                  ? ` · Khớp ${Math.round(d.match_score * 100)}%`
                  : ""}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ReasonBlock({
  reason,
  details,
  combinedLength,
  canClearAi,
  aiSelectionError,
  dentAiRecords,
  selectedRecordId,
  isLoadingRecords,
  isRecordsError,
  onRetryRecords,
  aiPreview,
  isLoadingPreview,
  isPreviewError,
  onRetryPreview,
  aiResult,
  disabled,
  onReasonChange,
  onDetailsChange,
  onSelectRecord,
  requiredError,
}: {
  reason: string;
  details: string;
  combinedLength: number;
  canClearAi: boolean;
  aiSelectionError: string | null;
  dentAiRecords: MedicalRecordSummaryOut[];
  selectedRecordId: string | null;
  isLoadingRecords: boolean;
  isRecordsError: boolean;
  onRetryRecords: () => void;
  aiPreview: AiPreviewResponse | null | undefined;
  isLoadingPreview: boolean;
  isPreviewError: boolean;
  onRetryPreview: () => void;
  aiResult: AiResultView;
  disabled: boolean;
  onReasonChange: (value: string) => void;
  onDetailsChange: (value: string) => void;
  onSelectRecord: (id: string | null) => void;
  requiredError?: string;
}) {
  const [showDetail, setShowDetail] = useState(false);
  const selected = dentAiRecords.find((r) => String(r.id) === selectedRecordId);
  const detections = getGingivitisDetections(selected?.ai_result_metadata);
  const options = [
    { id: null, label: "Không đính kèm ca AI" },
    ...dentAiRecords.map((record) => ({
      id: String(record.id),
      label: `Ca ${record.dental_case_id ? "#" + record.dental_case_id : String(record.id).slice(0, 8)} · ${new Date(record.created_at).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`,
    })),
  ];
  return (
    <div className="space-y-2">
      <label htmlFor="booking-reason" className="block text-xs font-medium text-muted-foreground">
        Lý do khám{REQUIRED_MARK}
      </label>
      <Input
        id="booking-reason"
        error={requiredError}
        value={reason}
        disabled={disabled}
        onChange={(event) => onReasonChange(event.target.value)}
        placeholder="Ví dụ: đau răng, tư vấn kết quả AI..."
        required
        className="text-base"
      />
      <Disclosure label="Thêm mô tả chi tiết" disabled={disabled}>
        <Textarea
          label="Chi tiết (không bắt buộc)"
          value={details}
          disabled={disabled}
          onChange={(event) => onDetailsChange(event.target.value)}
          rows={3}
          className="text-base"
          placeholder="Mô tả triệu chứng và điều bạn muốn trao đổi với bác sĩ..."
        />
      </Disclosure>
      <p
        className={`text-xs ${combinedLength > 500 ? "text-destructive" : "text-muted-foreground"}`}
      >
        {combinedLength}/500 ký tự
      </p>
      {combinedLength > 500 && (
        <Message
          severity="error"
          text="Lý do và chi tiết không được vượt quá 500 ký tự. Vui lòng rút gọn nội dung."
          className="w-full"
        />
      )}
      {dentAiRecords.length > 0 && (
        <Disclosure label="Đính kèm ca AI (không bắt buộc)" defaultOpen={Boolean(selectedRecordId)} disabled={disabled}>
          <Dropdown
            inputId="booking-case"
            aria-label="Chọn ca khám AI"
            value={selectedRecordId}
            options={options}
            optionLabel="label"
            optionValue="id"
            filter
            showClear
            placeholder="Không đính kèm ca AI"
            disabled={disabled || isLoadingRecords || isRecordsError}
            onChange={(event) => onSelectRecord(event.value ?? null)}
            className="w-full text-base"
          />
        </Disclosure>
      )}
      {(canClearAi || selectedRecordId || aiSelectionError) && (
        <Button
          type="button"
          variant="ghost"
          disabled={disabled}
          onClick={() => onSelectRecord(null)}
        >
          Bỏ ca AI đính kèm
        </Button>
      )}
      {aiSelectionError && (
        <Message severity="error" text={aiSelectionError} className="w-full" />
      )}
      {isLoadingRecords && (
        <Skeleton aria-label="Đang tải danh sách ca khám" className="h-11" />
      )}
      {isRecordsError && (
        <div className="space-y-2">
          <Message severity="error" text="Không tải được kết quả khám AI." />
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={onRetryRecords}
          >
            Thử lại kết quả AI
          </Button>
        </div>
      )}
      {!isLoadingRecords && !isRecordsError && dentAiRecords.length > 0 && (
        <div className="space-y-3">
          {selected ? (
            <>
              <p className="break-words text-sm text-muted-foreground">
                {aiResult.summary}
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => setShowDetail((value) => !value)}
                aria-expanded={showDetail}
                aria-controls="booking-ai-detail"
              >
                {showDetail ? "Ẩn chi tiết" : "Xem chi tiết"}
              </Button>
              {showDetail && (
                <div
                  id="booking-ai-detail"
                  className="space-y-4 rounded-lg bg-[var(--surface-hover)] p-3"
                >
                  {selected && detections.length > 0 && (
                    <GingivitisDetectionList detections={detections} />
                  )}
                  {isLoadingPreview && (
                    <Skeleton
                      aria-label="Đang tải ảnh phân tích"
                      className="h-16"
                    />
                  )}
                  {isPreviewError && (
                    <div className="space-y-2">
                      <Message
                        severity="error"
                        text="Không tải được ảnh phân tích."
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={onRetryPreview}
                      >
                        Thử lại ảnh phân tích
                      </Button>
                    </div>
                  )}
                  {!isLoadingPreview && !isPreviewError && aiPreview && (
                    <div className="space-y-3">
                      {aiPreview.summary && (
                        <p className="break-words text-sm">
                          {aiPreview.summary}
                        </p>
                      )}
                      {aiPreview.confidence_percent != null && (
                        <div>
                          <p className="mb-1 text-xs">
                            Độ tin cậy AI (dentAI):{" "}
                            {aiPreview.confidence_percent}%
                          </p>
                          <ProgressBar
                            value={aiPreview.confidence_percent}
                            showValue={false}
                            className="h-2"
                          />
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {aiPreview.assets.map((asset) =>
                          asset.download_url ? (
                            <a
                              key={asset.asset_id}
                              href="#"
                              aria-label={`Xem ảnh phân tích ${asset.kind}`}
                              onClick={(event) => {
                                event.preventDefault();
                                const src =
                                  event.currentTarget.querySelector("img")?.src;
                                if (src?.startsWith("blob:"))
                                  window.open(
                                    src,
                                    "_blank",
                                    "noopener,noreferrer",
                                  );
                              }}
                              className="block overflow-hidden rounded-lg border border-border"
                            >
                              <AuthenticatedImage
                                apiBaseUrl={
                                  import.meta.env.VITE_API_BASE_URL || "/api/v1"
                                }
                                src={asset.download_url}
                                alt={`Ảnh phân tích nha khoa ${asset.kind}`}
                                className="h-24 w-24 object-cover"
                              />
                            </a>
                          ) : (
                            <Badge key={asset.asset_id} variant="muted">
                              Ảnh đang xử lý
                            </Badge>
                          ),
                        )}
                      </div>
                      {aiPreview.disclaimer && (
                        <p className="text-xs italic text-muted-foreground">
                          {aiPreview.disclaimer}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

interface SummaryProps {
  selectedDate: string | null;
  selectedTime: string | null;
  selectedDoctor: BookingDoctorProfileOut | null;
  reason: string;
  aiAttached: boolean;
  aiResult: AiResultView;
  isPending: boolean;
  error: string | null;
  hasReason: boolean;
  onConfirm: () => void;
  onRetry?: () => void;
  onBack: () => void;
  onEdit?: (step: number) => void;
  selectedEndTime?: string | null;
  locked?: boolean;
}
function BookingRecoveryActions({
  isPending,
  onRetry,
  onCheckAppointments,
}: {
  isPending: boolean;
  onRetry: () => void;
  onCheckAppointments: () => void;
}) {
  const warningRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isPending) warningRef.current?.focus();
  }, [isPending]);

  return (
    <div className="space-y-2">
      <div ref={warningRef} tabIndex={-1}>
        <Message
          severity="warn"
          text="Chưa nhận được kết quả đặt lịch. Lịch có thể đã được lưu. Hãy thử lại đúng yêu cầu vừa gửi hoặc kiểm tra Lịch khám. Thử lại yêu cầu này sẽ không tạo lịch trùng."
          className="w-full"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={isPending} loading={isPending} onClick={onRetry}>
          Thử lại xác nhận
        </Button>
        <Button type="button" variant="outline" disabled={isPending} onClick={onCheckAppointments}>
          Kiểm tra Lịch khám
        </Button>
      </div>
    </div>
  );
}

function SummaryContent(props: SummaryProps & { inDialog?: boolean }) {
  const attendanceNoteId = useId();
  const {
    selectedDate,
    selectedTime,
    selectedDoctor,
    reason,
    aiAttached,
    aiResult,
    isPending,
    error,
    hasReason,
    onConfirm,
    onRetry,
    onBack,
    inDialog,
  } = props;
  return (
    <div className="booking-summary-content space-y-4">
      <h2 className="flex items-center gap-2 text-base font-semibold"><CalendarDays size={20} className="text-primary" aria-hidden />Tóm tắt lịch khám</h2>
      <dl className="booking-summary-rows text-sm">
        {[
          { label: "Ngày khám", icon: CalendarDays, value: selectedDate ? formatDisplayDate(selectedDate) : "Chưa chọn ngày", filled: Boolean(selectedDate) },
          { label: "Bác sĩ khám", icon: UserRound, value: selectedDoctor ? `BS. ${selectedDoctor.full_name}` : "Chưa chọn bác sĩ", filled: Boolean(selectedDoctor) },
          { label: "Giờ khám", icon: Clock, value: selectedTime ? `${formatTime(selectedTime)}${props.selectedEndTime ? ` – ${formatTime(props.selectedEndTime)}` : ""}` : "Chưa chọn giờ", filled: Boolean(selectedTime) },
        ].map((row, index) => (
          <div key={row.label} className="booking-summary-row" data-filled={row.filled}>
            <row.icon size={20} aria-hidden />
            <div><dt>{row.label}</dt><dd>{row.value}</dd></div>
            {row.filled && props.onEdit && <Button type="button" variant="ghost" disabled={isPending || props.locked}
              aria-label={`Đổi ${row.label.toLocaleLowerCase("vi")}`} className="booking-summary-edit" onClick={() => props.onEdit?.(index)}>Đổi</Button>}
          </div>
        ))}
        <div>
          <dt className="text-muted-foreground">Lý do tư vấn</dt>
          <dd className="mt-1 whitespace-pre-line break-words">
            {reason.trim() || "Chưa nhập"}
          </dd>
        </div>
        {aiAttached && (
          <div>
            <dt className="text-muted-foreground">Ca AI đính kèm</dt>
            <dd className="mt-1">
              {aiResult.caseId ? `Ca #${aiResult.caseId}` : "Ca AI đã chọn"}
            </dd>
          </div>
        )}
      </dl>
      {onRetry ? (
        inDialog && <BookingRecoveryActions isPending={isPending} onRetry={onRetry} onCheckAppointments={onBack} />
      ) : (
        <>
          {error && <Message severity="error" text={error} className="w-full" />}
          <div className="space-y-2">
            <p id={attendanceNoteId} className="text-xs leading-relaxed text-muted-foreground">
              Bạn có thể vào phòng từ 10 phút trước giờ hẹn. Nếu chưa vào khi hết thời gian cho phép, bạn sẽ không thể tham gia. Vui lòng kiểm tra lại giờ hẹn.
            </p>
            <Button
              type="button"
              disabled={isPending}
              loading={isPending}
              onClick={onConfirm}
              aria-describedby={attendanceNoteId}
              className="h-auto min-h-11 w-full whitespace-normal"
            >
              Xác nhận đặt lịch
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={onBack}
            className="min-h-11 w-full"
          >
            Quay lại danh sách
          </Button>
          <p className="text-xs text-muted-foreground">
            {!hasReason ? "Nhập lý do khám để tiếp tục." : "Lịch được xác nhận ngay sau khi đặt thành công."}
          </p>
        </>
      )}
    </div>
  );
}
function SummaryBottomSheet({
  open,
  onClose,
  ...props
}: SummaryProps & { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !props.isPending) onClose();
      }}
    >
      <DialogContent
        id={BOOKING_SUMMARY_DIALOG_ID}
        hideClose={props.isPending}
        dismissableMask={!props.isPending}
        closeOnEscape={!props.isPending}
        aria-label="Tóm tắt lịch hẹn"
        className="booking-page max-w-lg [&_button]:min-h-11"
      >
        <DialogHeader>
          <DialogTitle>Kiểm tra lịch hẹn</DialogTitle>
          <DialogDescription>
            Kiểm tra ngày, giờ và nội dung trước khi xác nhận.
          </DialogDescription>
        </DialogHeader>
        <SummaryContent {...props} inDialog />
      </DialogContent>
    </Dialog>
  );
}
function bookingError(error: unknown): string {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail))
    return detail[0]?.msg || "Không đặt được lịch. Vui lòng thử lại.";
  return "Không đặt được lịch. Vui lòng thử lại.";
}

type DoctorOption = {
  id: string;
  label: string;
  openSlots?: number;
};

function BookingForm() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const dentalCaseIdParam = searchParams.get("dental_case_id");
  const dentalCaseRefParam = searchParams.get("dental_case_ref");
  const dentalImageRefParam = searchParams.get("dental_image_ref");
  const routeState = (location.state ?? {}) as BookingLocationState;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { identity, notify } = useUI();
  const mounted = useRef(true);
  const owner = useRef({
    userId: useAuthStore.getState().user?.id,
    sessionOwner: captureTeleSessionOwner(),
  });
  const pending = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);
  const doctorPickerRef = useRef<Dropdown>(null);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia("(width < 768px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(width < 768px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const hasExplicitAi = Boolean(
    routeState.medicalRecordId ||
    dentalCaseIdParam ||
    dentalCaseRefParam ||
    dentalImageRefParam,
  );
  const [recordTouched, setRecordTouched] = useState(false);
  const [viewMonth, setViewMonth] = useState(
    () =>
      new Date(
        `${new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()).slice(0, 7)}-01T00:00:00`,
      ),
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [slotNeedsReselection, setSlotNeedsReselection] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{
    step: number;
    focusInput: boolean;
    dialog: HTMLElement | null;
  } | null>(null);
  const [confirmationStep, setConfirmationStep] = useState<number | "waiting" | null>(null);
  const focusSection = useCallback((value: number, focusInput = false) => {
    setFocusRequest({ step: value, focusInput, dialog: document.getElementById(BOOKING_SUMMARY_DIALOG_ID) });
  }, []);
  useEffect(() => {
    if (!focusRequest) return;
    const { dialog, focusInput, step: targetStep } = focusRequest;
    let frame: number | undefined;
    const focus = () => {
      frame = requestAnimationFrame(() => {
        const heading = formRef.current?.querySelector<HTMLElement>(`[data-booking-heading="${targetStep}"]`);
        const target = focusInput && targetStep === 3
          ? formRef.current?.querySelector<HTMLInputElement>("#booking-reason")
          : heading;
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "start", behavior: "instant" });
        setFocusRequest(null);
      });
    };
    // PrimeReact restores the trigger's focus when the dialog exits.
    let observer: MutationObserver | undefined;
    if (dialog?.isConnected) {
      observer = new MutationObserver(() => {
        if (dialog.isConnected) return;
        observer?.disconnect();
        focus();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    } else {
      focus();
    }
    return () => {
      observer?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [focusRequest]);
  const [reason, setReason] = useState(
    routeState.prefillReason ??
      routeState.chiefComplaint ??
      (hasExplicitAi ? "Tư vấn kết quả AI" : ""),
  );
  const [details, setDetails] = useState("");
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(
    routeState.medicalRecordId ?? null,
  );
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [sheetMode, setSheetMode] = useState<"summary" | "review" | null>(null);
  const [booked, setBooked] = useState<{
    appointment: AppointmentOut;
    doctorName: string;
  } | null>(null);
  const [clockTick, setClockTick] = useState(0);
  type Attempt = {
    owner: string;
    payload: AppointmentCreate;
    doctorName: string;
  };
  const [uncertainAttempt, setUncertainAttempt] = useState<Attempt | null>(
    null,
  );
  // Giữ nguyên yêu cầu chưa rõ kết quả; không vô tình đặt thêm lịch khác
  // khi yêu cầu trước có thể đã được backend lưu thành công.
  const formLocked = Boolean(uncertainAttempt);

  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(
      () => setClockTick((tick) => tick + 1),
      1000,
    );
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, []);
  const isCurrentOwner = () =>
    mounted.current &&
    useAuthStore.getState().isAuthenticated &&
    useAuthStore.getState().user?.id === owner.current.userId &&
    captureTeleSessionOwner() === owner.current.sessionOwner;
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date());
  const fromDate = toLocalIso(
    new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1),
  );
  const toDate = toLocalIso(
    new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0),
  );
  const combinedReason = [
    reason.trim(),
    details.trim() ? `Chi tiết: ${details.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const recordsQuery = useQuery({
    queryKey: ["patient-medical-records", identity],
    queryFn: () =>
      medicalRecordApi.list() as Promise<MedicalRecordSummaryOut[]>,
  });
  const dentAiRecords = useMemo(
    () =>
      recordsQuery.isError
        ? []
        : (recordsQuery.data ?? []).filter(
            (record) =>
              record.booking_eligible === true &&
              (record.source === "dentai" ||
                record.dental_case_id != null ||
                record.ai_diagnosis_text != null),
          ),
    [recordsQuery.data, recordsQuery.isError],
  );
  useEffect(() => {
    if (recordTouched || !hasExplicitAi || !recordsQuery.isSuccess) return;
    const matched = dentAiRecords.find((record) => {
      if (
        routeState.medicalRecordId &&
        String(record.id) !== routeState.medicalRecordId
      )
        return false;
      if (
        dentalCaseIdParam &&
        String(record.dental_case_id) !== dentalCaseIdParam
      )
        return false;
      if (dentalCaseRefParam || dentalImageRefParam) {
        const images = Array.isArray(record.ai_result_metadata?.images)
          ? record.ai_result_metadata.images
          : [];
        return images.some(
          (image: unknown) =>
            isRecord(image) &&
            (!dentalCaseRefParam || image.case_ref === dentalCaseRefParam) &&
            (!dentalImageRefParam || image.image_ref === dentalImageRefParam),
        );
      }
      return true;
    });
    if (matched) setSelectedRecordId(String(matched.id));
  }, [
    recordTouched,
    hasExplicitAi,
    recordsQuery.isSuccess,
    dentAiRecords,
    routeState.medicalRecordId,
    dentalCaseIdParam,
    dentalCaseRefParam,
    dentalImageRefParam,
  ]);
  const selectedDentAiRecord =
    dentAiRecords.find((record) => String(record.id) === selectedRecordId) ??
    null;
  const selectedAiContext = useMemo(() => {
    const rawImages: unknown = selectedDentAiRecord?.ai_result_metadata?.images;
    const images = Array.isArray(rawImages) ? rawImages.filter(isRecord) : [];
    const validImages = images.filter(
      (image) =>
        typeof image.case_ref === "string" &&
        Boolean(image.case_ref.trim()) &&
        typeof image.image_ref === "string" &&
        Boolean(image.image_ref.trim()),
    );
    const image =
      !recordTouched && (dentalCaseRefParam || dentalImageRefParam)
        ? validImages.find(
            (item) =>
              (!dentalCaseRefParam || item.case_ref === dentalCaseRefParam) &&
              (!dentalImageRefParam || item.image_ref === dentalImageRefParam),
          )
        : validImages[0];
    return image
      ? {
          case_ref: image.case_ref as string,
          image_ref: image.image_ref as string,
        }
      : undefined;
  }, [
    selectedDentAiRecord,
    recordTouched,
    dentalCaseRefParam,
    dentalImageRefParam,
  ]);
  const aiSelectionError =
    !recordTouched &&
    hasExplicitAi &&
    recordsQuery.isSuccess &&
    (!selectedDentAiRecord ||
      (routeState.medicalRecordId &&
        String(selectedDentAiRecord.id) !== routeState.medicalRecordId) ||
      (dentalCaseIdParam &&
        String(selectedDentAiRecord.dental_case_id) !== dentalCaseIdParam) ||
      ((dentalCaseRefParam || dentalImageRefParam) && !selectedAiContext))
      ? "Không tìm thấy đúng ca/ảnh AI đã gửi từ dentAI. Chọn lại ca hoặc bỏ đính kèm để tiếp tục."
      : selectedRecordId && recordsQuery.isSuccess && !selectedDentAiRecord
        ? "Ca AI đã chọn không còn khả dụng. Vui lòng chọn lại hoặc bỏ đính kèm."
        : null;
  const previewCaseId = selectedDentAiRecord?.dental_case_id;
  const previewQuery = useQuery({
    queryKey: ["ai-preview", previewCaseId, identity],
    queryFn: () =>
      medicalRecordApi.getAiPreviewByDentalCase(String(previewCaseId)),
    enabled: previewCaseId != null && !aiSelectionError,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const aiResult = useMemo<AiResultView>(() => {
    if (selectedDentAiRecord) {
      const summary =
        selectedDentAiRecord.ai_diagnosis_text ??
        (selectedDentAiRecord.dental_case_id
          ? `Ca khám #${selectedDentAiRecord.dental_case_id} từ dentAI`
          : "Kết quả phân tích từ dentAI");
      const maxMgi = Math.max(
        0,
        ...getGingivitisDetections(selectedDentAiRecord.ai_result_metadata).map(
          (detection) => detection.mgi_level,
        ),
      );
      const high = maxMgi >= 3,
        medium = maxMgi === 2;
      return {
        summary: summary.length > 100 ? `${summary.slice(0, 97)}...` : summary,
        caseId: selectedDentAiRecord.dental_case_id,
        risk: high
          ? "Cao (MGI 3-4)"
          : medium
            ? "Trung bình (MGI 2)"
            : "Nhẹ (MGI 0-1)",
        pain: high ? "Nặng" : medium ? "Trung bình" : "Nhẹ",
        priority: high ? "24h" : "48h",
        riskPercent: high ? 85 : medium ? 60 : 30,
        painPercent: high ? 75 : medium ? 45 : 20,
        priorityPercent: high ? 90 : 70,
      };
    }
    const urgent = ["urgent", "high"].includes(
      routeState.urgencyLevel?.toLowerCase() ?? "",
    );
    return {
      summary:
        routeState.aiResult?.summary ??
        routeState.aiNote ??
        "Kết quả phân tích từ dentAI",
      risk: routeState.aiResult?.risk ?? (urgent ? "Cao" : "Trung bình"),
      pain: routeState.aiResult?.pain ?? "Nhẹ",
      priority: routeState.aiResult?.priority ?? (urgent ? "24h" : "48h"),
      riskPercent: clampPercent(
        routeState.aiResult?.riskPercent,
        urgent ? 86 : 62,
      ),
      painPercent: clampPercent(routeState.aiResult?.painPercent, 34),
      priorityPercent: clampPercent(
        routeState.aiResult?.priorityPercent,
        urgent ? 88 : 78,
      ),
    };
  }, [
    selectedDentAiRecord,
    routeState.aiResult,
    routeState.aiNote,
    routeState.urgencyLevel,
  ]);

  const datesQuery = useQuery({
    queryKey: ["booking-dates", identity, fromDate, toDate, selectedDoctorId],
    queryFn: ({ signal }) =>
      selectedDoctorId
        ? scheduleApi.getBookingDoctorDates(selectedDoctorId, fromDate, toDate, signal)
        : scheduleApi.getBookingDates(fromDate, toDate, signal),
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const { availableDateSet, fullDateSet } = useMemo(() => {
    const availableDateSet = new Set<string>();
    const fullDateSet = new Set<string>();
    for (const day of (datesQuery.isError ? [] : datesQuery.data ?? [])) {
      if (day.date < today) continue;
      if (day.has_available_slot) availableDateSet.add(day.date);
      else if (selectedDoctorId) fullDateSet.add(day.date);
    }
    return { availableDateSet, fullDateSet };
  }, [datesQuery.data, datesQuery.isError, selectedDoctorId, today]);
  const selectedDateUnavailable = Boolean(
    selectedDate && datesQuery.isSuccess && !availableDateSet.has(selectedDate),
  );
  const directoryQuery = useQuery({
    queryKey: ["booking-doctors", identity, "directory", today],
    queryFn: ({ signal }) => scheduleApi.getBookingDoctorDirectory(signal),
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const doctorsQuery = useQuery({
    queryKey: ["booking-doctors", identity, selectedDate],
    queryFn: ({ signal }) =>
      scheduleApi.getBookingDoctors(selectedDate!, signal),
    enabled: Boolean(selectedDate),
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const selectedDayDoctor = doctorsQuery.data?.find((doctor) => doctor.doctor_id === selectedDoctorId);
  const selectedDoctor = selectedDayDoctor
    ?? directoryQuery.data?.find((doctor) => doctor.doctor_id === selectedDoctorId)
    ?? null;
  const doctorListQuery = selectedDate ? doctorsQuery : directoryQuery;
  const doctorOptions = useMemo(() => {
    const doctors: (BookingDoctorProfileOut & { available_slot_count?: number })[] = doctorListQuery.data ?? [];
    const options: DoctorOption[] = doctors.map((doctor) => ({
      id: doctor.doctor_id,
      label: `BS. ${doctor.full_name}`,
      openSlots: doctor.available_slot_count,
    }));
    options.sort((a, b) =>
      Number(a.openSlots === 0) - Number(b.openSlots === 0) || a.label.localeCompare(b.label, "vi"),
    );
    return selectedDate ? options : [{ id: "", label: "Tất cả bác sĩ" }, ...options];
  }, [selectedDate, doctorListQuery.data]);
  const slotsQuery = useQuery({
    queryKey: ["booking-slots", identity, selectedDate, selectedDoctorId],
    queryFn: async ({ signal }) => {
      // Tính cả thời gian chờ phản hồi, tránh mở lại giờ đã sát mốc 5 phút
      // khi mạng chậm. Backend vẫn kiểm tra mốc chính xác trước khi tạo lịch.
      const observedAt = performance.now();
      const slots = await scheduleApi.getBookingSlots(
        selectedDoctorId!,
        selectedDate!,
        signal,
      );
      return { ...slots, observedAt };
    },
    enabled: Boolean(selectedDate && selectedDoctorId),
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const matchingSlots =
    slotsQuery.data?.doctor_id === selectedDoctorId &&
    slotsQuery.data?.target_date === selectedDate
      ? slotsQuery.data
      : undefined;
  const effectiveEarliest = useMemo(() => {
    void clockTick;
    if (!matchingSlots) return null;
    return (
      new Date(matchingSlots.earliest_booking_at).getTime() +
      Math.max(0, performance.now() - matchingSlots.observedAt)
    );
  }, [matchingSlots, clockTick]);
  const selectedSlot = matchingSlots?.slots.find(
    (slot) => slot.start_time === selectedTime,
  );
  const slotAvailable = Boolean(
    selectedSlot && !unavailableReason(selectedSlot, effectiveEarliest),
  );
  const invalidateAvailability = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["booking-dates", identity] }),
      queryClient.invalidateQueries({
        queryKey: ["booking-doctors", identity],
      }),
      queryClient.invalidateQueries({ queryKey: ["booking-slots", identity] }),
    ]);

  const book = useMutation({
    mutationFn: async (attempt: Attempt) => {
      const key = await getBookingRequestKey(attempt.owner, attempt.payload);
      if (!isCurrentOwner())
        throw new DOMException("Phiên đăng nhập đã thay đổi", "AbortError");
      const result = await appointmentApi.create(attempt.payload, key);
      if (!isCurrentOwner())
        throw new DOMException("Phiên đăng nhập đã thay đổi", "AbortError");
      await completeBookingRequest(attempt.owner, attempt.payload);
      return result;
    },
    onSuccess: (appointment, attempt) => {
      if (!isCurrentOwner()) return;
      setUncertainAttempt(null);
      setSheetMode(null);
      setBooked({
        appointment,
        doctorName: appointment.doctor_name || attempt.doctorName,
      });
      notify({
        severity: "success",
        summary: "Đặt lịch thành công — lịch đã được xác nhận",
      });
      void invalidateAvailability();
      void queryClient.invalidateQueries({ queryKey: ["appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["patient-medical-records"] });
      void queryClient.invalidateQueries({
        queryKey: ["patient", "dashboard"],
      });
    },
    onError: (error, attempt) => {
      if (!isCurrentOwner()) return;
      const status = (error as { response?: { status?: number } }).response
        ?.status;
      const detail = (error as { response?: { data?: { detail?: { code?: string; message?: string } } } }).response?.data?.detail;
      if (status === 409 && detail?.code === "ai_case_unavailable") {
        setUncertainAttempt(null);
        setSelectionError(detail.message || "Ca AI không còn được đính kèm. Vui lòng chọn ca mới hoặc bỏ đính kèm.");
        void recordsQuery.refetch();
        return;
      }
      if (
        status === 400 ||
        status === 409 ||
        status === 404 ||
        status === 422
      ) {
        setUncertainAttempt(null);
        setSelectedTime(null);
        setSelectionError(
          status === 409
            ? "Khung giờ vừa thay đổi. Vui lòng kiểm tra và chọn lại giờ của bác sĩ đã chọn."
            : bookingError(error),
        );
        void invalidateAvailability();
      } else if (status !== 401 && status !== 403) {
        // Khi mất phản hồi, chỉ gửi lại đúng yêu cầu cũ; không đặt một lịch mới.
        setUncertainAttempt(attempt);
      }
    },
    onSettled: () => {
      pending.current = false;
    },
  });
  const { reset: resetBooking } = book;
  const clearFormError = useCallback(() => {
    setSelectionError(null);
    setConfirmationStep(null);
    setUncertainAttempt(null);
    resetBooking();
  }, [resetBooking]);
  const selectDate = useCallback(
    (day: string) => {
      if (
        pending.current ||
        uncertainAttempt ||
        datesQuery.isError ||
        day === selectedDate ||
        !availableDateSet.has(day) ||
        day < today
      )
        return;
      setSelectedDate(day);
      setSelectedTime(null);
      setSlotNeedsReselection(false);
      clearFormError();
    },
    [availableDateSet, today, selectedDate, datesQuery.isError, clearFormError, uncertainAttempt],
  );
  const selectDoctor = (doctorId: string | null) => {
    if (pending.current || uncertainAttempt || doctorId === selectedDoctorId) return;
    if (doctorId && selectedDate && !doctorsQuery.data?.some(
      (doctor) => doctor.doctor_id === doctorId && doctor.can_book,
    )) {
      setSelectedDate(null);
    }
    setSelectedDoctorId(doctorId);
    setSelectedTime(null);
    setSlotNeedsReselection(false);
    clearFormError();
  };
  const changeMonth = useCallback(
    (month: Date) => {
      if (pending.current || uncertainAttempt) return;
      setViewMonth(new Date(month.getFullYear(), month.getMonth(), 1));
      setSelectedDate(null);
      setSelectedTime(null);
      setSlotNeedsReselection(false);
      clearFormError();
    },
    [clearFormError, uncertainAttempt],
  );
  useEffect(() => {
    if (
      uncertainAttempt ||
      pending.current ||
      !selectedTime ||
      slotsQuery.isFetching
    )
      return;
    if (!selectedDayDoctor?.can_book || !slotAvailable || selectedDateUnavailable) {
      setSelectedTime(null);
      setSlotNeedsReselection(true);
    }
  }, [
    selectedTime,
    selectedDayDoctor?.can_book,
    selectedDateUnavailable,
    slotAvailable,
    slotsQuery.isFetching,
    uncertainAttempt,
  ]);
  const canBook = Boolean(
    selectedDate &&
    selectedDate >= today &&
    availableDateSet.has(selectedDate) &&
    selectedDayDoctor?.can_book &&
    selectedTime &&
    slotAvailable &&
    !datesQuery.isFetching &&
    !datesQuery.isError &&
    !doctorsQuery.isFetching &&
    !doctorsQuery.isError &&
    !slotsQuery.isFetching &&
    !slotsQuery.isError &&
    reason.trim() &&
    combinedReason.length <= 500 &&
    !aiSelectionError &&
    (!hasExplicitAi ||
      recordTouched ||
      (recordsQuery.isSuccess && selectedDentAiRecord)) &&
    (!selectedRecordId ||
      (selectedDentAiRecord &&
        !recordsQuery.isFetching &&
        !recordsQuery.isError)),
  );
  const handleConfirm = () => {
    if (pending.current || book.isPending || !isCurrentOwner()) return;
    if (
      !uncertainAttempt &&
      (!canBook || !selectedDate || !selectedDoctorId || !selectedTime)
    ) {
      setSelectionError(
        "Vui lòng chọn ngày, bác sĩ, giờ còn trống và nhập lý do khám hợp lệ trước khi xác nhận.",
      );
      return;
    }
    const attempt = uncertainAttempt ?? {
      owner: identity,
      doctorName: selectedDoctor!.full_name,
      payload: {
        doctor_id: selectedDoctorId!,
        scheduled_at: selectedTime!,
        reason: combinedReason,
        chat_session_id: routeState.chatSessionId,
        twin_id: routeState.twinId,
        medical_record_id: selectedRecordId ?? undefined,
        context_ref: selectedRecordId ? selectedAiContext : undefined,
      },
    };
    pending.current = true;
    book.mutate(attempt);
  };

  const hasReason = Boolean(reason.trim());
  const stepIssues: (string | null)[] = [null, null, null, null];
  if (!selectedDate) {
    stepIssues[0] = "Vui lòng chọn ngày khám.";
  } else if (datesQuery.isError) {
    stepIssues[0] = "Vui lòng thử tải lại lịch bác sĩ.";
  } else if (!datesQuery.isFetching && selectedDateUnavailable) {
    stepIssues[0] = "Ngày đã chọn không còn giờ trống. Vui lòng chọn ngày khác.";
  }
  if (doctorListQuery.isError) {
    stepIssues[1] = "Vui lòng thử tải lại danh sách bác sĩ.";
  } else if (!selectedDoctorId) {
    stepIssues[1] = "Vui lòng chọn bác sĩ.";
  } else if (selectedDate && doctorsQuery.isSuccess && !doctorsQuery.isFetching && !selectedDayDoctor?.can_book) {
    stepIssues[0] ??= "Bác sĩ đã chọn không còn giờ trống trong ngày này. Vui lòng chọn ngày khác.";
  }
  if (!selectedTime) {
    stepIssues[2] = slotNeedsReselection
      ? SLOT_NO_LONGER_AVAILABLE
      : "Vui lòng chọn giờ khám.";
  } else if (slotsQuery.isError) {
    stepIssues[2] = "Vui lòng thử tải lại khung giờ.";
  } else if (slotsQuery.isSuccess && !slotsQuery.isFetching && !slotAvailable) {
    stepIssues[2] = SLOT_NO_LONGER_AVAILABLE;
  }
  if (!hasReason) {
    stepIssues[3] = "Vui lòng nhập lý do khám.";
  } else if (combinedReason.length > 500) {
    stepIssues[3] = "Vui lòng rút gọn lý do và mô tả còn tối đa 500 ký tự.";
  } else if (aiSelectionError) {
    stepIssues[3] = aiSelectionError;
  } else if (recordsQuery.isError && (selectedRecordId || (hasExplicitAi && !recordTouched))) {
    stepIssues[3] = "Vui lòng thử tải lại hoặc bỏ ca AI đính kèm.";
  }

  const issueOrder = isMobile ? [3, 1, 0, 2] : [3, 0, 1, 2];
  const issueStep = issueOrder.find((index) => stepIssues[index]);
  const confirmationMessage = typeof confirmationStep === "number"
    ? stepIssues[confirmationStep]
    : null;
  const showStepIssue = useCallback((target: number) => {
    setConfirmationStep(target);
    focusSection(target, target === 3);
    setSheetMode(null);
  }, [focusSection]);
  useEffect(() => {
    if (sheetMode !== "review" || book.isPending || pending.current || uncertainAttempt) return;
    if (issueStep !== undefined) showStepIssue(issueStep);
  }, [book.isPending, issueStep, sheetMode, showStepIssue, uncertainAttempt]);

  const canProceed = () => {
    if (pending.current || book.isPending || !isCurrentOwner()) return false;
    if (uncertainAttempt) return true;
    if (issueStep !== undefined) {
      showStepIssue(issueStep);
      return false;
    }
    if (!canBook) {
      setConfirmationStep("waiting");
      return false;
    }
    setConfirmationStep(null);
    return true;
  };

  const openReview = () => {
    if (canProceed()) setSheetMode("review");
  };
  const waitingMessage = confirmationStep === "waiting" && !canBook
    ? "Đang kiểm tra lịch và thông tin đính kèm. Vui lòng thử lại."
    : null;
  const selectionMessage = selectionError ?? (slotNeedsReselection ? SLOT_NO_LONGER_AVAILABLE : null);
  const summary: SummaryProps = {
    selectedDate,
    selectedTime,
    selectedDoctor,
    reason: combinedReason,
    aiAttached: Boolean(selectedRecordId && selectedDentAiRecord),
    aiResult,
    isPending: book.isPending,
    error: waitingMessage ?? (book.isError ? bookingError(book.error) : null),
    hasReason,
    onConfirm: () => { if (canProceed()) handleConfirm(); },
    onRetry: uncertainAttempt ? handleConfirm : undefined,
    onBack: () => navigate("/appointments"),
    selectedEndTime: selectedSlot?.end_time,
    locked: formLocked,
    onEdit: (value) => { focusSection(value); setSheetMode(null); },
  };

  if (booked)
    return (
      <Card className="booking-page mx-auto max-w-lg">
        <CardContent className="space-y-4 p-6 text-center">
          <CheckCircle2 size={40} className="mx-auto text-success" />
          <h1 className="text-xl font-semibold">Đặt lịch thành công!</h1>
          <Badge variant="success">Đã xác nhận</Badge>
          <p className="text-sm font-medium">
            Bác sĩ phụ trách: {booked.doctorName}
          </p>
          <p className="text-sm">
            {formatDisplayDate(
              new Intl.DateTimeFormat("sv-SE", {
                timeZone: "Asia/Ho_Chi_Minh",
              }).format(new Date(booked.appointment.scheduled_at)),
            )}{" "}
            · {formatTime(booked.appointment.scheduled_at)} (GMT+7)
          </p>
          <p className="text-sm text-muted-foreground">
            Lịch tư vấn đã được xác nhận. Xem chi tiết trong mục Lịch khám.
          </p>
          <Button
            type="button"
            onClick={() => navigate("/appointments")}
            className="min-h-11"
          >
            Xem lịch khám của tôi
          </Button>
        </CardContent>
      </Card>
    );

  const stepFeedback = (index: number) => confirmationStep === index && confirmationMessage && (
    <Message severity="error" text={confirmationMessage} className="w-full" />
  );

  const doctorPanel = (
    <section className="booking-doctor-panel min-w-0 space-y-2" aria-labelledby="booking-doctor-heading">
      <h2 id="booking-doctor-heading" data-booking-heading="1" tabIndex={-1} className="booking-panel-title">
        Chọn bác sĩ{REQUIRED_MARK}
      </h2>
      {stepFeedback(1)}
      <div className="flex items-center gap-1">
        <Dropdown
          ref={doctorPickerRef}
          inputId="booking-doctor"
          aria-labelledby="booking-doctor-heading"
          value={selectedDoctorId ?? (selectedDate ? null : "")}
          options={doctorOptions}
          optionLabel="label"
          optionValue="id"
          placeholder="Chọn bác sĩ"
          filter
          filterLocale="vi"
          filterInputAutoFocus={!isMobile}
          resetFilterOnHide
          filterPlaceholder="Tìm tên bác sĩ"
          emptyFilterMessage="Không tìm thấy bác sĩ."
          pt={{
            input: (options) => ({
              "aria-expanded": options?.state.overlayVisible ?? false,
              "aria-controls": options?.state.overlayVisible ? "booking-doctor-options" : undefined,
            }),
            list: { id: "booking-doctor-options" },
            select: { "aria-hidden": true },
            trigger: { "aria-hidden": true },
            filterInput: { "aria-label": "Tìm tên bác sĩ" },
          }}
          disabled={book.isPending || formLocked || doctorListQuery.isError || !doctorListQuery.data?.length}
          onChange={(event) => selectDoctor(event.value || null)}
          itemTemplate={(option: DoctorOption) => (
            <div className="booking-doctor-option">
              <span>{option.label}</span>
              {option.openSlots !== undefined && (
                <small>{option.openSlots > 0 ? `Còn ${option.openSlots} khung giờ` : "Hết giờ trong ngày đã chọn"}</small>
              )}
            </div>
          )}
          className="booking-doctor-picker min-w-0 flex-1"
        />
        {selectedDate && selectedDoctorId && (
          <Button
            type="button"
            variant="ghost"
            aria-label="Bỏ chọn bác sĩ"
            title="Bỏ chọn bác sĩ"
            disabled={book.isPending || formLocked}
            onClick={() => {
              doctorPickerRef.current?.focus();
              selectDoctor(null);
            }}
            className="h-11 w-11 shrink-0 px-0"
          >
            <X size={16} aria-hidden />
          </Button>
        )}
      </div>
      {doctorListQuery.isLoading && (
        <p role="status" className="text-sm text-muted-foreground">Đang tải bác sĩ…</p>
      )}
      {doctorListQuery.isError && (
        <div className="space-y-2">
          <Message severity="error" text="Không tải được danh sách bác sĩ." />
          <Button type="button" variant="outline" disabled={book.isPending || formLocked}
            onClick={() => void doctorListQuery.refetch()}
          >
            Thử lại danh sách bác sĩ
          </Button>
        </div>
      )}
      {doctorListQuery.isSuccess && !doctorListQuery.data.length && (
        <p role="status" className="text-sm text-muted-foreground">
          {selectedDate ? "Không có bác sĩ làm việc vào ngày đã chọn." : "Chưa có bác sĩ có lịch làm việc sắp tới."}
        </p>
      )}
    </section>
  );
  const datePanel = (
    <section className="booking-calendar-panel min-w-0 space-y-3" aria-label="Chọn ngày khám">
      <h2 data-booking-heading="0" tabIndex={-1} className="booking-panel-title">
        Chọn ngày khám{REQUIRED_MARK}
      </h2>
      {stepFeedback(0)}
      <CalendarGrid
        viewMonth={viewMonth}
        selectedDate={selectedDate}
        today={today}
        availableDateSet={availableDateSet}
        fullDateSet={fullDateSet}
        disabled={book.isPending || formLocked}
        onSelectDate={selectDate}
        onMonthChange={changeMonth}
      />
      <div className="booking-calendar-legend text-xs text-muted-foreground">
        <span><i aria-hidden className="booking-day-dot" />Còn giờ</span>
        {selectedDoctorId && <span><i aria-hidden className="booking-day-dot booking-day-dot-full" />Đã đầy</span>}
        <span>GMT+7</span>
      </div>
      {datesQuery.isLoading && <p role="status" className="text-sm text-muted-foreground">Đang tải lịch khám…</p>}
      {datesQuery.isError && (
        <div className="space-y-2">
          <Message severity="error" text="Không tải được lịch khám." />
          <Button type="button" variant="outline" disabled={book.isPending || formLocked}
            onClick={() => void datesQuery.refetch()}
          >
            Thử lại lịch khám
          </Button>
        </div>
      )}
      {datesQuery.isSuccess && !availableDateSet.size && (
        <p role="status" className="text-sm text-muted-foreground">
          {selectedDoctorId && !fullDateSet.size
            ? "Bác sĩ chưa có lịch làm việc trong tháng này. Hãy xem tháng tiếp theo."
            : "Tháng này không còn giờ trống. Hãy xem tháng tiếp theo."}
        </p>
      )}
    </section>
  );
  const timePanel = (
    <section className="booking-time-panel min-w-0 space-y-3" aria-label="Chọn giờ khám">
      <div className="booking-step-header">
        <h2 data-booking-heading="2" tabIndex={-1} className="booking-panel-title">
          Giờ khám{REQUIRED_MARK}
        </h2>
        {selectedDate && (
          <Button
            type="button"
            variant="ghost"
            className="booking-refresh h-auto min-h-11 whitespace-normal px-2 text-xs"
            disabled={book.isPending}
            onClick={() => void invalidateAvailability()}
          >
            <RefreshCw size={16} aria-hidden />
            Cập nhật lịch trống
          </Button>
        )}
      </div>
      {selectedDate && <p className="text-sm text-muted-foreground">{formatDisplayDate(selectedDate, false)}</p>}
      {stepFeedback(2)}
      {selectedDoctorId && slotsQuery.isError && !selectedDateUnavailable ? (
        <div className="space-y-2">
          <Message
            severity="error"
            text="Không tải được giờ khám của bác sĩ đã chọn."
          />
          <Button
            type="button"
            variant="outline"
            disabled={book.isPending}
            onClick={() => void slotsQuery.refetch()}
          >
            Thử lại khung giờ
          </Button>
        </div>
      ) : (
        <TimeSlots
          nextAvailableDate={[...availableDateSet].filter((date) => date > (selectedDate ?? today)).sort()[0]}
          onSelectDate={selectDate}
          times={selectedDateUnavailable ? undefined : matchingSlots?.slots}
          selectedTime={selectedTime}
          selectedDate={selectedDate}
          hasDoctor={Boolean(selectedDoctorId)}
          earliest={effectiveEarliest}
          isPending={
            book.isPending || formLocked || slotsQuery.isFetching || datesQuery.isError
          }
          isLoading={Boolean(selectedDoctorId) && !selectedDateUnavailable && slotsQuery.isLoading}
          onSelect={(time) => {
            if (
              pending.current ||
              uncertainAttempt ||
              datesQuery.isError ||
              !selectedDate ||
              !availableDateSet.has(selectedDate) ||
              slotsQuery.isFetching
            )
              return;
            const slot = matchingSlots?.slots.find(
              (item) => item.start_time === time,
            );
            if (!slot || unavailableReason(slot, effectiveEarliest))
              return;
            setSelectedTime(time);
            setSlotNeedsReselection(false);
            clearFormError();
          }}
        />
      )}
    </section>
  );
  const reasonPanel = (
    <section className="booking-reason-panel min-w-0 space-y-3" aria-label="Lý do khám">
      <h2 data-booking-heading="3" tabIndex={-1} className="booking-panel-title">
        Bạn muốn bác sĩ tư vấn điều gì?
      </h2>
      {hasReason && stepFeedback(3)}
      <ReasonBlock
        requiredError={!hasReason && confirmationStep === 3 ? confirmationMessage ?? undefined : undefined}
        reason={reason}
        details={details}
        combinedLength={combinedReason.length}
        canClearAi={hasExplicitAi && !recordTouched}
        aiSelectionError={aiSelectionError}
        dentAiRecords={dentAiRecords}
        selectedRecordId={selectedRecordId}
        isLoadingRecords={recordsQuery.isLoading}
        isRecordsError={recordsQuery.isError}
        onRetryRecords={() => void recordsQuery.refetch()}
        aiPreview={previewQuery.data}
        isLoadingPreview={previewCaseId != null && previewQuery.isLoading}
        isPreviewError={previewQuery.isError}
        onRetryPreview={() => void previewQuery.refetch()}
        aiResult={aiResult}
        disabled={book.isPending || formLocked}
        onReasonChange={(value) => { setReason(value); clearFormError(); }}
        onDetailsChange={(value) => { setDetails(value); clearFormError(); }}
        onSelectRecord={(id) => { setRecordTouched(true); setSelectedRecordId(id); clearFormError(); }}
      />
    </section>
  );
  const formStatus = (
    <div className="booking-form-status space-y-3">
      {selectionMessage && selectionMessage !== confirmationMessage && (
        <Message
          severity="error"
          text={selectionMessage}
          className="w-full"
        />
      )}
      {book.isError && !uncertainAttempt && (
        <Message
          severity="error"
          text={bookingError(book.error)}
          className="w-full"
        />
      )}
      {!sheetMode && summary.onRetry && (
        <BookingRecoveryActions isPending={book.isPending} onRetry={summary.onRetry} onCheckAppointments={summary.onBack} />
      )}
    </div>
  );
  return (
    <div ref={formRef} className="booking-page booking-form space-y-4 [&_button]:min-h-11">
      <header>
        <h1 className="text-xl font-semibold">Đặt lịch tư vấn online</h1>
        <p className="mt-2 text-sm text-muted-foreground">Chọn lịch phù hợp để tư vấn cùng bác sĩ.</p>
      </header>
      <div className="booking-layout grid items-start gap-4">
        <div className="min-w-0 space-y-4">
          <Card><CardContent className="p-4">{reasonPanel}</CardContent></Card>
          <Card>
            <CardContent className="booking-choice-card space-y-4 p-4">
              <div className="booking-panels">
                {doctorPanel}
                {datePanel}
                {timePanel}
              </div>
              {formStatus}
            </CardContent>
          </Card>
        </div>
        <aside aria-label="Tóm tắt lịch khám" className="booking-summary hidden min-w-0 md:block lg:sticky lg:top-4">
          <Card><CardContent className="p-4">
            <SummaryContent {...summary} onConfirm={openReview} />
          </CardContent></Card>
        </aside>
      </div>
      {isMobile && (
        <div className="booking-confirm-footer">
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" disabled={book.isPending}
              onClick={() => setSheetMode("summary")}
              aria-label="Xem tóm tắt lịch hẹn"
              className="h-auto min-w-0 flex-1 flex-col items-start gap-1 whitespace-normal px-0 text-left">
              <span className="line-clamp-1 break-all text-xs text-muted-foreground">
                {selectedDoctor ? `BS. ${selectedDoctor.full_name}` : "Lịch hẹn"}
              </span>
              <span className="text-sm">
                {selectedDate
                  ? `${formatDisplayDate(selectedDate, false)}${selectedTime ? " · " + formatTime(selectedTime) : ""}`
                  : "Chưa chọn ngày / bác sĩ / giờ"}
              </span>
            </Button>
            <Button type="button" disabled={book.isPending} loading={book.isPending}
              onClick={openReview} className="h-auto shrink-0 whitespace-normal px-3">
              Xác nhận đặt lịch
            </Button>
          </div>
          {waitingMessage && <p role="status" className="mt-2 text-xs text-muted-foreground">{waitingMessage}</p>}
        </div>
      )}
      <SummaryBottomSheet
        open={sheetMode !== null}
        onClose={() => setSheetMode(null)}
        {...summary}
      />
    </div>
  );
}

export default function BookAppointmentPage() {
  const { identity } = useUI();
  const location = useLocation();
  return <BookingForm key={`${identity}:${location.search}:${location.key}`} />;
}
