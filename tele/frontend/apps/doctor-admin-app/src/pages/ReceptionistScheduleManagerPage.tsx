import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Plus,
  Save,
  Upload,
  UserMinus,
  Users,
  X,
  RefreshCw,
  Button,
  Card,
  CardContent,
  Avatar,
  Calendar,
  Dropdown,
  DataTable,
  Column,
  Tag,
  Message,
  SkeletonCard,
  useUI,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@app/ui";
import { createScheduleApi } from "@app/api-client";
import { api } from "../api";
import {
  parseCsv,
  generateSampleCsvContent,
  countConflictingDoctors,
  type CsvParseResult,
  type DoctorSummary,
  type DaysByDoctor,
} from "../lib/scheduleCsv";
import { toDateInput as toLocalIso } from "../lib/dateInput";
import {
  emptyScheduleDraft,
  partitionScheduleCsv,
  sameDays,
  scheduleDraftReducer,
} from "../lib/scheduleDraft";

const scheduleApi = createScheduleApi(api);
type Workday = { work_date: string };
type SaveResult = {
  added: number[];
  removed: number[];
  failed: { day: number; reason: string }[];
};
type DoctorSaveOutcome = {
  doctorId: string;
  result?: SaveResult;
  error?: string;
  status?: number;
};
type SaveInput = {
  scope: string;
  year: number;
  month: number;
  items: { doctorId: string; days: number[] }[];
};
const errorStatus = (error: unknown) =>
  (error as { response?: { status?: number } })?.response?.status;
const errorMessage = (error: unknown) => {
  const detail = (error as { response?: { data?: { detail?: unknown } } })
    ?.response?.data?.detail;
  return typeof detail === "string"
    ? detail
    : "Không thể lưu lịch bác sĩ này. Vui lòng thử lại.";
};
const directorySignature = (
  doctors: DoctorSummary[],
  blocked: { doctorId: string; day: number }[],
) =>
  JSON.stringify({
    doctors: doctors.map((d) => [d.doctor_id, d.full_name, d.email]).sort(),
    blocked,
  });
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
function getDateLabel(year: number, monthIndex: number, day: number) {
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).format(new Date(year, monthIndex, day));
}
function getDaysFromWorkdays(
  workdays: Workday[] | undefined,
  year: number,
  monthIndex: number,
) {
  const month = String(monthIndex + 1).padStart(2, "0");
  return [
    ...new Set(
      (workdays ?? [])
        .filter(
          (workday) => workday.work_date.slice(0, 7) === `${year}-${month}`,
        )
        .map((workday) => Number(workday.work_date.slice(8, 10)))
        .filter((day) => Number.isInteger(day) && day > 0),
    ),
  ].sort((a, b) => a - b);
}

function SelectedDayPanel({
  selectedDay,
  year,
  monthIndex,
  today,
  workingDoctors,
  availableDoctors,
  blocked,
  loading,
  error,
  readyIds,
  onAddDoctor,
  onRemoveDoctor,
}: {
  selectedDay: number;
  year: number;
  monthIndex: number;
  today: string;
  workingDoctors: DoctorSummary[];
  availableDoctors: DoctorSummary[];
  blocked: boolean;
  loading: boolean;
  error: boolean;
  readyIds: Set<string>;
  onAddDoctor: (id: string) => void;
  onRemoveDoctor: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const past = toLocalIso(new Date(year, monthIndex, selectedDay)) < today;
  const label = getDateLabel(year, monthIndex, selectedDay);
  useEffect(() => setAdding(false), [selectedDay, year, monthIndex]);
  return (
    <Card aria-labelledby="selected-day-title">
      <CardContent>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="selected-day-title" className="text-base font-semibold">
              Bác sĩ làm việc — {label}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Phân công ngày trực và lưu thay đổi ở cuối trang.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={past || blocked || !availableDoctors.length}
            onClick={() => setAdding(!adding)}
          >
            {adding ? <X size={18} /> : <Plus size={18} />}{" "}
            {adding ? "Đóng danh sách" : "Thêm bác sĩ"}
          </Button>
        </div>
        {past && (
          <Message
            severity="info"
            text="Ngày đã qua: chỉ xem lịch, không thêm hoặc xóa phân công."
            className="mt-4 w-full justify-start"
          />
        )}
        {adding && (
          <div
            role="region"
            aria-label="Danh sách bác sĩ đã được duyệt"
            className="mt-4 space-y-2"
          >
            <label
              htmlFor="assign-doctor"
              className="block text-sm font-medium"
            >
              Chọn bác sĩ đã được duyệt
            </label>
            <Dropdown
              dropdownIcon={<ChevronDown size={18} />}
              inputId="assign-doctor"
              aria-label="Chọn bác sĩ đã được duyệt"
              ariaLabel="Chọn bác sĩ đã được duyệt"
              value={null}
              options={availableDoctors}
              optionLabel="full_name"
              optionValue="doctor_id"
              filter
              filterBy="full_name,email"
              filterPlaceholder="Tìm tên hoặc email"
              placeholder="Chọn bác sĩ"
              emptyFilterMessage="Không tìm thấy bác sĩ phù hợp."
              emptyMessage="Tất cả bác sĩ đã được phân công."
              disabled={past || blocked}
              onChange={(event) => {
                onAddDoctor(event.value);
                setAdding(false);
              }}
              className="w-full sm:max-w-md"
            />
          </div>
        )}
        <div className="mt-4">
          {loading ? (
            <div role="status" aria-label="Đang tải lịch bác sĩ">
              <SkeletonCard />
            </div>
          ) : error && !workingDoctors.length && !availableDoctors.length ? (
            <Message
              severity="error"
              text="Một số lịch bác sĩ chưa tải được. Thử lại trước khi phân công."
              className="w-full justify-start"
            />
          ) : !workingDoctors.length ? (
            <div className="space-y-2 py-4 text-center">
              <Users size={24} className="mx-auto text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Chưa có bác sĩ làm việc trong ngày này
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {workingDoctors.map((doctor) => (
                <div
                  key={doctor.doctor_id}
                  className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-primary-soft p-4"
                >
                  <Avatar
                    label={getInitials(doctor.full_name)}
                    shape="circle"
                    className="size-10 shrink-0 bg-primary text-primary-foreground"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">
                      {doctor.full_name}
                    </p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {doctor.specialty || "Bác sĩ đã được duyệt"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={
                      past || blocked || !readyIds.has(doctor.doctor_id)
                    }
                    onClick={() => onRemoveDoctor(doctor.doctor_id)}
                    aria-label={`Xóa ${doctor.full_name} khỏi ngày này`}
                    className="size-11 shrink-0 p-0"
                  >
                    <UserMinus size={18} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function CsvImportSection({
  doctors,
  year,
  month,
  monthIndex,
  disabled,
  onParsed,
}: {
  doctors: DoctorSummary[];
  year: number;
  month: number;
  monthIndex: number;
  disabled: boolean;
  onParsed: (result: CsvParseResult, doctors: DoctorSummary[]) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const readerRef = useRef<FileReader | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [fileError, setFileError] = useState("");

  useEffect(
    () => () => {
      if (readerRef.current?.readyState === FileReader.LOADING)
        readerRef.current.abort();
    },
    [],
  );

  const handleDownloadSample = () => {
    const content = generateSampleCsvContent(doctors, year, month);
    const blob = new Blob(["\uFEFF" + content], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lich_mau_thang_${month}_${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const file = e.target.files?.[0];
    setFileError("");

    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setFileError("Vui lòng chọn file có định dạng .csv");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.size === 0) {
      setFileError("File CSV trống, vui lòng kiểm tra lại.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setIsReading(true);
    const reader = new FileReader();
    readerRef.current = reader;
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const result = parseCsv(text, doctors, year, monthIndex);
        onParsed(result, doctors);
      } catch (error) {
        setFileError(
          error instanceof Error
            ? error.message
            : "Không thể đọc file CSV. Vui lòng kiểm tra định dạng.",
        );
      } finally {
        setIsReading(false);
        // Reset để có thể upload lại cùng file
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    };
    reader.onerror = () => {
      setFileError("Lỗi khi đọc file. Vui lòng thử lại.");
      setIsReading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    reader.readAsText(file, "utf-8");
  };

  return (
    <Card aria-labelledby="csv-import-title">
      <CardContent>
        <div className="flex flex-wrap items-center gap-2">
          <FileSpreadsheet size={20} className="text-primary" />
          <h2 id="csv-import-title" className="text-base font-semibold">
            Nhập lịch từ CSV
          </h2>
          <Tag value={formatMonth(year, month)} severity="info" />
        </div>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Các cột: <strong>ngay</strong> (DD/MM/YYYY),{" "}
          <strong>ten_bac_si</strong>. Tên được ưu tiên liên kết với bác sĩ
          dentAI; chỉ cần bổ sung <strong>email</strong> khi có nhiều bác sĩ
          trùng tên. Có thể bỏ cột email hoặc để trống nếu tên duy nhất. File cũ
          chỉ có email vẫn dùng được.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={handleDownloadSample}
            aria-label="Tải file CSV mẫu về máy"
          >
            <Download size={18} />
            Tải file CSV mẫu
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            loading={isReading}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Chọn file CSV để nhập lịch"
          >
            <Upload size={18} />
            Chọn file CSV
          </Button>
        </div>
        {/* D8: giữ input file ẩn và FileReader/parser CSV hiện có; nút chọn file dùng PrimeReact. */}
        <input
          ref={fileInputRef}
          type="file"
          disabled={disabled || isReading}
          accept=".csv"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          File .csv, mã hóa UTF-8. Xem trước dữ liệu rồi lưu thay đổi để áp
          dụng.
        </p>
        {fileError && (
          <Message
            severity="error"
            text={fileError}
            className="mt-4 w-full justify-start"
          />
        )}
      </CardContent>
    </Card>
  );
}

function CsvPreviewDialog({
  open,
  result,
  doctors,
  month,
  year,
  onClose,
  onApply,
  busy,
  blocked,
  note,
}: {
  open: boolean;
  result: CsvParseResult | null;
  doctors: DoctorSummary[];
  month: number;
  year: number;
  onClose: () => void;
  onApply: () => void;
  busy: boolean;
  blocked: { doctorId: string; day: number }[];
  note: string;
}) {
  if (!result) return null;
  const matched = result.matched
    .filter(
      (item) =>
        !blocked.some(
          (row) => row.doctorId === item.doctorId && row.day === item.day,
        ),
    )
    .map((item) => ({
      key: `${item.doctorId}:${item.day}`,
      doctorId: item.doctorId,
      doctor:
        doctors.find((doctor) => doctor.doctor_id === item.doctorId)
          ?.full_name || "Bác sĩ",
      email:
        doctors.find((doctor) => doctor.doctor_id === item.doctorId)?.email ||
        "—",
      date: `${String(item.day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`,
    }));
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="max-w-3xl [&_button]:min-h-11 [&_button]:min-w-11">
        <DialogHeader>
          <DialogTitle>
            Xem trước dữ liệu CSV — Tháng {month}/{year}
          </DialogTitle>
          <DialogDescription>
            Áp dụng vào bản nháp trước; chỉ cập nhật server sau khi bấm Lưu tất
            cả thay đổi.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {note && <Message severity="warn" text={note} />}
          {blocked.length > 0 && (
            <section aria-label="Ngày CSV chưa thể áp dụng">
              <Message
                severity="warn"
                text={`${blocked.length} ngày không được áp dụng vì bác sĩ không còn đủ điều kiện hoặc chưa tải được lịch. Các dòng khác vẫn giữ đúng bác sĩ đã đối chiếu.`}
              />
              <ul className="mt-2 space-y-2 text-sm">
                {blocked.map((row) => (
                  <li key={`${row.doctorId}:${row.day}`}>
                    {doctors.find((doctor) => doctor.doctor_id === row.doctorId)
                      ?.full_name ?? "Bác sĩ không còn trong danh sách"}
                    : ngày {row.day}/{month}/{year}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="flex flex-wrap gap-2">
            <Tag
              severity="success"
              value={`${matched.length} ngày hợp lệ · ${new Set(matched.map((item) => item.doctorId)).size} bác sĩ`}
            />
            {result.unmatched.length > 0 && (
              <Tag
                severity="warning"
                value={`${result.unmatched.length} dòng không hợp lệ`}
              />
            )}{" "}
            {result.outOfMonth > 0 && (
              <Tag
                severity="secondary"
                value={`${result.outOfMonth} ngày ngoài tháng bị bỏ qua`}
              />
            )}
          </div>
          <DataTable
            value={matched}
            dataKey="key"
            paginator={matched.length > 5}
            rows={5}
            emptyMessage="Không có dữ liệu hợp lệ. Kiểm tra ngày, tên bác sĩ và tháng đang chọn; bổ sung email nếu trùng tên."
            size="small"
          >
            <Column field="date" header="Ngày" />
            <Column field="doctor" header="Bác sĩ" />
            <Column
              field="email"
              header="Email"
              body={(item) => <span className="break-all">{item.email}</span>}
            />
          </DataTable>
          {result.unmatched.length > 0 && (
            <section aria-label="Danh sách dòng CSV không hợp lệ">
              <h3 className="mb-2 text-sm font-medium">Dòng cần sửa</h3>
              <DataTable
                value={result.unmatched}
                paginator={result.unmatched.length > 5}
                rows={5}
                size="small"
              >
                <Column field="row" header="Dòng" />
                <Column
                  header="Dữ liệu"
                  body={(item) => (
                    <span className="break-all">
                      {[item.rawDate, item.name, item.email]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                />
                <Column field="reason" header="Lý do" />
              </DataTable>
            </section>
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            aria-label="Hủy, đóng dialog xem trước"
          >
            Hủy
          </Button>
          <Button
            type="button"
            onClick={onApply}
            disabled={busy || !matched.length}
            loading={busy}
            aria-label={`Áp dụng ${matched.length} ngày hợp lệ từ CSV`}
          >
            Áp dụng {matched.length ? `(${matched.length} ngày)` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
function CsvConflictDialog({
  open,
  conflictCount,
  onClose,
  onMerge,
  onOverwrite,
  busy,
}: {
  open: boolean;
  conflictCount: number;
  onClose: () => void;
  onMerge: () => void;
  onOverwrite: () => void;
  busy: boolean;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="[&_button]:min-h-11 [&_button]:min-w-11">
        <DialogHeader>
          <DialogTitle>Xung đột với lịch hiện tại</DialogTitle>
          <DialogDescription>
            {conflictCount} bác sĩ trong CSV đã có ngày trực trong tháng đang
            chọn.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Message
            severity="info"
            text="Gộp: giữ ngày trực đang có và thêm ngày từ CSV."
            className="w-full"
          />
          <Message
            severity="warn"
            text="Ghi đè: thay lịch tháng của các bác sĩ trong CSV bằng các ngày của file."
            className="w-full"
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onMerge}
            disabled={busy}
            aria-label="Gộp: giữ lịch cũ và thêm ngày từ CSV"
          >
            Gộp lịch
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={onOverwrite}
            disabled={busy}
            aria-label="Ghi đè toàn bộ lịch bằng dữ liệu CSV"
          >
            Ghi đè
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ReceptionistScheduleManagerPage() {
  const { identity } = useUI();
  return <ScheduleManager key={identity} />;
}

function ScheduleManager() {
  const queryClient = useQueryClient();
  const { identity, notify, confirm } = useUI();
  const navigationPending = useRef(false);
  const operationPending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [viewDate, setViewDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState<number | null>(
    new Date().getDate(),
  );
  const [draft, dispatchDraft] = useReducer(
    scheduleDraftReducer,
    emptyScheduleDraft(""),
  );
  const [saveError, setSaveError] = useState("");
  const [lastSave, setLastSave] = useState<DoctorSaveOutcome[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [csvParseResult, setCsvParseResult] = useState<CsvParseResult | null>(
    null,
  );
  const [csvDoctors, setCsvDoctors] = useState<DoctorSummary[]>([]);
  const [csvBlocked, setCsvBlocked] = useState<
    { doctorId: string; day: number }[]
  >([]);
  const [csvNote, setCsvNote] = useState("");
  const csvValidatedSignature = useRef("");
  const [showPreviewDialog, setShowPreviewDialog] = useState(false);
  const [showConflictDialog, setShowConflictDialog] = useState(false);
  const [csvAppliedBanner, setCsvAppliedBanner] = useState<{
    count: number;
  } | null>(null);
  const csvBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (csvBannerTimerRef.current) clearTimeout(csvBannerTimerRef.current);
    },
    [],
  );

  const year = viewDate.getFullYear();
  const monthIndex = viewDate.getMonth();
  const month = monthIndex + 1;
  const scope = `${identity}:${year}-${month}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const isCurrent = (value: string) =>
    mounted.current && scopeRef.current === value;
  const today = toLocalIso(new Date());
  const fromDate = toLocalIso(new Date(year, monthIndex, 1));
  const toDate = toLocalIso(new Date(year, monthIndex + 1, 0));

  const doctorsQuery = useQuery<DoctorSummary[]>({
    queryKey: ["scheduling-doctors", identity],
    queryFn: ({ signal }) =>
      api
        .get<DoctorSummary[]>("/admin/doctors", {
          params: { approval_status: "approved", for_scheduling: true },
          signal,
        })
        .then((response) => response.data),
    retry: (count, error) =>
      ![401, 403, 404].includes(errorStatus(error) ?? 0) && count < 1,
  });
  const doctors = useMemo(() => doctorsQuery.data ?? [], [doctorsQuery.data]);
  const refetchDoctors = doctorsQuery.refetch;
  const scheduleKey = scope;
  const scheduleQueryOptions = (doctorId: string) => ({
    queryKey: ["schedule-overview", doctorId, year, month, identity],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api
        .get<Workday[]>("/schedule/workdays", {
          params: { from_date: fromDate, to_date: toDate, doctor_id: doctorId },
          signal,
        })
        .then((response) => response.data),
    staleTime: 30_000,
    retry: (count: number, error: unknown) =>
      ![401, 403, 404].includes(errorStatus(error) ?? 0) && count < 1,
  });
  const scheduleQueries = useQueries({
    queries: doctors.map((doctor) => ({
      ...scheduleQueryOptions(doctor.doctor_id),
      enabled: doctorsQuery.isSuccess,
    })),
  });
  const currentDraft =
    draft.scope === scope ? draft : emptyScheduleDraft(scope);
  const baselineDaysByDoctor: DaysByDoctor = Object.fromEntries(
    Object.entries(currentDraft.entries).map(([id, entry]) => [
      id,
      entry.baseline,
    ]),
  );
  const pendingDaysByDoctor: DaysByDoctor = Object.fromEntries(
    Object.entries(currentDraft.entries).map(([id, entry]) => [
      id,
      entry.pending,
    ]),
  );
  const readyIds = new Set(
    doctors
      .filter(
        (doctor, index) =>
          scheduleQueries[index]?.isSuccess &&
          !scheduleQueries[index]?.isFetching &&
          currentDraft.entries[doctor.doctor_id],
      )
      .map((doctor) => doctor.doctor_id),
  );
  const allSchedulesLoading = scheduleQueries.some((query) => query.isLoading);
  const allSchedulesReady = doctors.length === readyIds.size;
  const hasScheduleError = scheduleQueries.some((query) => query.isError);
  const failedDoctors = doctors.filter(
    (_, index) => scheduleQueries[index]?.isError,
  );

  useEffect(() => {
    if (!doctorsQuery.isSuccess) return;
    const loaded: DaysByDoctor = {};
    doctors.forEach((doctor, index) => {
      const query = scheduleQueries[index];
      if (query?.isSuccess && !query.isFetching)
        loaded[doctor.doctor_id] = getDaysFromWorkdays(
          query.data,
          year,
          monthIndex,
        );
    });
    dispatchDraft({ type: "reconcile", scope, doctors, loaded });
  }, [
    doctorsQuery.isSuccess,
    doctors,
    scheduleQueries,
    year,
    monthIndex,
    scope,
  ]);

  // Một đợt lỗi mục tiêu chỉ đối soát danh mục một lần; không tạo vòng lặp 404/refetch.
  const autoReconciled = useRef("");
  const invalidTargets = doctors
    .filter(
      (_, index) =>
        scheduleQueries[index]?.isError &&
        [403, 404].includes(errorStatus(scheduleQueries[index].error) ?? 0),
    )
    .map((doctor) => doctor.doctor_id)
    .sort()
    .join(",");
  useEffect(() => {
    if (!invalidTargets) {
      autoReconciled.current = "";
      return;
    }
    const key = `${scope}:${invalidTargets}`;
    if (autoReconciled.current === key) return;
    autoReconciled.current = key;
    void refetchDoctors();
  }, [invalidTargets, scope, refetchDoctors]);

  const doctorIdsByDay: Record<number, string[]> = {};
  doctors.forEach((doctor) => {
    (pendingDaysByDoctor[doctor.doctor_id] ?? []).forEach((day) => {
      (doctorIdsByDay[day] ??= []).push(doctor.doctor_id);
    });
  });
  const workingDoctorsForDay =
    selectedDay === null
      ? []
      : doctors.filter((doctor) =>
          doctorIdsByDay[selectedDay]?.includes(doctor.doctor_id),
        );
  const availableDoctorsForDay =
    selectedDay === null
      ? []
      : doctors.filter(
          (doctor) =>
            readyIds.has(doctor.doctor_id) &&
            !doctorIdsByDay[selectedDay]?.includes(doctor.doctor_id),
        );
  const dirtyDoctorIds = doctors
    .filter(
      (doctor) =>
        currentDraft.entries[doctor.doctor_id] &&
        !sameDays(
          pendingDaysByDoctor[doctor.doctor_id],
          baselineDaysByDoctor[doctor.doctor_id],
        ),
    )
    .map((doctor) => doctor.doctor_id);
  const dirtyDoctors = doctors.filter((doctor) =>
    dirtyDoctorIds.includes(doctor.doctor_id),
  );
  const dirtyDayCount = dirtyDoctorIds.reduce(
    (total, id) =>
      total +
      [
        ...new Set([...pendingDaysByDoctor[id], ...baselineDaysByDoctor[id]]),
      ].filter(
        (day) =>
          pendingDaysByDoctor[id].includes(day) !==
          baselineDaysByDoctor[id].includes(day),
      ).length,
    0,
  );
  const detached = Object.entries(currentDraft.detached);

  const saveMutation = useMutation<DoctorSaveOutcome[], Error, SaveInput>({
    mutationFn: async (input) => {
      const fresh = await doctorsQuery.refetch({ throwOnError: true });
      if (!isCurrent(input.scope)) return [];
      const eligible = new Set(
        (fresh.data ?? []).map((doctor) => doctor.doctor_id),
      );
      return Promise.all(
        input.items.map(
          async ({ doctorId, days }): Promise<DoctorSaveOutcome> => {
            if (!eligible.has(doctorId))
              return {
                doctorId,
                status: 404,
                error:
                  "Bác sĩ không còn đủ điều kiện phân công. Phần chưa lưu đã được giữ riêng.",
              };
            if (!isCurrent(input.scope))
              return { doctorId, error: "Phạm vi thao tác đã thay đổi." };
            try {
              return {
                doctorId,
                result: await scheduleApi.bulkSetMonth(
                  doctorId,
                  input.year,
                  input.month,
                  days,
                ),
              };
            } catch (error) {
              return {
                doctorId,
                error: errorMessage(error),
                status: errorStatus(error),
              };
            }
          },
        ),
      );
    },
    onSuccess: (outcomes, input) => {
      // Kết quả gắn với ID/tháng/danh tính lúc gửi, không lấy vị trí danh mục hiện tại.
      outcomes.forEach(
        (outcome) =>
          void queryClient.invalidateQueries({
            queryKey: [
              "schedule-overview",
              outcome.doctorId,
              input.year,
              input.month,
              identity,
            ],
          }),
      );
      if (!isCurrent(input.scope)) return;
      dispatchDraft({ type: "saved", scope: input.scope, results: outcomes });
      const reported = outcomes.map((outcome) => ({
        ...outcome,
        error:
          outcome.error ??
          (outcome.result?.failed.length
            ? outcome.result.failed
                .map((row) => `Ngày ${row.day}: ${row.reason}`)
                .join("; ")
            : undefined),
      }));
      setLastSave(reported);
      const failed = reported.some((outcome) => outcome.error);
      notify({
        severity: failed ? "warn" : "success",
        summary: failed ? "Một số ngày chưa lưu được" : "Đã lưu lịch bác sĩ",
      });
      setSaveError(
        failed
          ? "Một số ngày chưa lưu được. Kiểm tra kết quả từng bác sĩ; bản nháp chưa lưu vẫn được giữ."
          : "",
      );
      setCsvAppliedBanner(null);
      if (failed) void doctorsQuery.refetch();
    },
    onError: (_, input) => {
      if (!isCurrent(input.scope)) return;
      setSaveError(
        "Chưa xác minh được danh sách bác sĩ. Chưa gửi thay đổi lịch; bản nháp vẫn được giữ.",
      );
      notify({ severity: "error", summary: "Chưa lưu được lịch" });
    },
    onSettled: () => {
      operationPending.current = false;
    },
  });
  const blocked =
    saveMutation.isPending ||
    checking ||
    !doctorsQuery.isSuccess ||
    doctorsQuery.isFetching;
  const csvImportReady = !blocked && readyIds.size > 0;
  const updateDoctorDay = (
    doctorId: string,
    day: number,
    shouldAssign: boolean,
  ) => {
    if (blocked || !readyIds.has(doctorId)) return;
    dispatchDraft({
      type: "edit",
      scope,
      id: doctorId,
      day,
      assign: shouldAssign,
    });
    setLastSave(null);
    setSaveError("");
  };
  const shiftMonth = (offset: number) => {
    if (blocked) return;
    setViewDate(new Date(year, monthIndex + offset, 1));
    setSelectedDay(null);
    setLastSave(null);
    setSaveError("");
    setCsvParseResult(null);
    setShowPreviewDialog(false);
    setShowConflictDialog(false);
    setCsvAppliedBanner(null);
    if (csvBannerTimerRef.current) clearTimeout(csvBannerTimerRef.current);
  };
  const handleCsvParsed = (result: CsvParseResult, source: DoctorSummary[]) => {
    if (!isCurrent(scope)) return;
    const partition = partitionScheduleCsv(result.matched, doctors, readyIds);
    setCsvParseResult(result);
    setCsvDoctors(source);
    setCsvBlocked(partition.blocked);
    setCsvNote("");
    csvValidatedSignature.current = directorySignature(
      source,
      partition.blocked,
    );
    setShowPreviewDialog(true);
  };
  async function prepareCsv() {
    if (!csvParseResult || blocked || operationPending.current) return null;
    operationPending.current = true;
    const requestScope = scope;
    setChecking(true);
    try {
      const fresh = await doctorsQuery.refetch({ throwOnError: true });
      if (!isCurrent(requestScope)) return null;
      const eligible = fresh.data ?? [];
      const ids = new Set(eligible.map((doctor) => doctor.doctor_id));
      const targets = [
        ...new Set(csvParseResult.matched.map((row) => row.doctorId)),
      ].filter((id) => ids.has(id));
      const loaded: DaysByDoctor = {};
      await Promise.all(
        targets.map(async (id) => {
          try {
            const rows = await queryClient.fetchQuery({
              ...scheduleQueryOptions(id),
              staleTime: 0,
            });
            loaded[id] = getDaysFromWorkdays(rows, year, monthIndex);
          } catch {
            /* Lỗi mục tiêu được ghi ở preview; không coi như lịch trống. */
          }
        }),
      );
      if (!isCurrent(requestScope)) return null;
      const action = {
        type: "reconcile" as const,
        scope,
        doctors: eligible,
        loaded,
      };
      const freshDraft = scheduleDraftReducer(currentDraft, action);
      dispatchDraft(action);
      const partition = partitionScheduleCsv(
        csvParseResult.matched,
        eligible,
        new Set(Object.keys(loaded)),
      );
      const signature = directorySignature(eligible, partition.blocked);
      setCsvBlocked(partition.blocked);
      // Giữ nhãn người bị loại trong preview, không khớp lại dòng sang người trùng tên.
      setCsvDoctors([
        ...eligible,
        ...csvDoctors.filter((doctor) => !ids.has(doctor.doctor_id)),
      ]);
      if (signature !== csvValidatedSignature.current) {
        csvValidatedSignature.current = signature;
        setCsvNote(
          "Danh sách bác sĩ hoặc lịch tải được đã thay đổi. Kiểm tra lại các dòng bên dưới rồi áp dụng lại.",
        );
        setShowConflictDialog(false);
        setShowPreviewDialog(true);
        return null;
      }
      return {
        matched: partition.matched,
        pending: Object.fromEntries(
          Object.entries(freshDraft.entries).map(([id, entry]) => [
            id,
            entry.pending,
          ]),
        ),
      };
    } catch {
      if (isCurrent(requestScope)) {
        setCsvNote(
          "Chưa xác minh được danh sách bác sĩ. Bản nháp chưa thay đổi; vui lòng thử lại.",
        );
        setShowConflictDialog(false);
        setShowPreviewDialog(true);
      }
      return null;
    } finally {
      operationPending.current = false;
      if (isCurrent(requestScope)) setChecking(false);
    }
  }
  const handlePreviewApply = async () => {
    const validated = await prepareCsv();
    if (!validated?.matched.length) return;
    setShowPreviewDialog(false);
    if (countConflictingDoctors(validated.matched, validated.pending) > 0)
      setShowConflictDialog(true);
    else applyValidatedCsv("merge", validated.matched);
  };
  const handlePreviewClose = () => {
    if (checking) return;
    setShowPreviewDialog(false);
    setCsvParseResult(null);
  };
  const handleConflictClose = () => {
    if (checking) return;
    setShowConflictDialog(false);
    setCsvParseResult(null);
  };
  function applyValidatedCsv(
    mode: "merge" | "overwrite",
    matched: { doctorId: string; day: number }[],
  ) {
    dispatchDraft({ type: "csv", scope, matched, mode });
    setShowConflictDialog(false);
    setCsvParseResult(null);
    setLastSave(null);
    setSaveError("");
    setCsvAppliedBanner({ count: matched.length });
    notify({
      severity: "info",
      summary: "Đã áp dụng CSV vào bản nháp",
      detail: `${matched.length} ngày. Bấm Lưu tất cả thay đổi để cập nhật lịch.`,
    });
    if (csvBannerTimerRef.current) clearTimeout(csvBannerTimerRef.current);
    csvBannerTimerRef.current = setTimeout(
      () => setCsvAppliedBanner(null),
      5000,
    );
  }
  const doApplyCsv = async (mode: "merge" | "overwrite") => {
    const validated = await prepareCsv();
    if (validated?.matched.length) applyValidatedCsv(mode, validated.matched);
  };
  const conflictCount = csvParseResult
    ? countConflictingDoctors(
        csvParseResult.matched.filter(
          (item) =>
            !csvBlocked.some(
              (row) => row.doctorId === item.doctorId && row.day === item.day,
            ),
        ),
        pendingDaysByDoctor,
      )
    : 0;

  async function changeMonth(date: Date, selectDay: number | null = null) {
    if (blocked || navigationPending.current) return;
    navigationPending.current = true;
    const requestScope = scope;
    try {
      const offset =
        (date.getFullYear() - year) * 12 + date.getMonth() - monthIndex;
      if (
        offset &&
        (dirtyDoctorIds.length || detached.length) &&
        !(await confirm({
          header: "Chuyển tháng khi chưa lưu",
          message:
            "Các thay đổi chưa lưu của tháng hiện tại sẽ bị bỏ. Bạn muốn chuyển tháng?",
          acceptLabel: "Bỏ bản nháp và chuyển tháng",
          rejectLabel: "Ở lại",
        }))
      )
        return;
      if (!isCurrent(requestScope)) return;
      if (offset) shiftMonth(offset);
      if (selectDay !== null) setSelectedDay(selectDay);
    } finally {
      navigationPending.current = false;
    }
  }
  async function retrySchedules() {
    if (blocked || operationPending.current) return;
    operationPending.current = true;
    const requestScope = scope;
    setChecking(true);
    try {
      const fresh = await doctorsQuery.refetch({ throwOnError: true });
      if (!isCurrent(requestScope)) return;
      await Promise.allSettled(
        (fresh.data ?? []).map((doctor) =>
          queryClient.fetchQuery({
            ...scheduleQueryOptions(doctor.doctor_id),
            staleTime: 0,
          }),
        ),
      );
    } catch {
      if (isCurrent(requestScope))
        setSaveError(
          "Chưa làm mới được danh sách bác sĩ. Bản nháp vẫn được giữ.",
        );
    } finally {
      operationPending.current = false;
      if (isCurrent(requestScope)) setChecking(false);
    }
  }
  function saveSchedules() {
    if (blocked || operationPending.current) return;
    operationPending.current = true;
    saveMutation.mutate({
      scope,
      year,
      month,
      items: dirtyDoctorIds
        .filter((id) => readyIds.has(id))
        .map((doctorId) => ({
          doctorId,
          days: [...pendingDaysByDoctor[doctorId]],
        })),
    });
  }
  const synchronized =
    doctorsQuery.isSuccess &&
    !blocked &&
    allSchedulesReady &&
    !hasScheduleError &&
    !dirtyDoctorIds.length &&
    !detached.length;

  return (
    <div className="space-y-6 [&_button]:min-h-11 [&_button]:min-w-11">
      <Card>
        <CardContent>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold">
                Quản lý lịch làm việc bác sĩ
              </h1>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Chọn ngày để xem và phân công bác sĩ. Lưu tất cả thay đổi để cập
                nhật lịch chung của quản trị viên và lễ tân.
              </p>
            </div>
            <div className="space-y-2">
              <Tag value={formatMonth(year, month)} severity="info" />
              <Tag
                value={
                  synchronized
                    ? "Đã đồng bộ"
                    : detached.length
                      ? "Có bản nháp chưa áp dụng"
                      : dirtyDoctorIds.length
                        ? "Có thay đổi chưa lưu"
                        : "Chưa tải xong lịch"
                }
                severity={synchronized ? "success" : "warning"}
              />
              <Button
                type="button"
                variant="outline"
                disabled={blocked}
                onClick={() => void retrySchedules()}
              >
                <RefreshCw size={18} /> Làm mới danh sách và lịch
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      {detached.length > 0 && (
        <Card>
          <CardContent>
            <h2 className="text-base font-semibold">Bản nháp chưa áp dụng</h2>
            <Message
              severity="warn"
              text="Bác sĩ dưới đây không còn trong danh sách đủ điều kiện phân công. Phần chưa lưu được giữ riêng và không được gửi lên server. Mở khóa không tự áp dụng lại bản nháp này."
              className="mt-4"
            />
            <ul className="mt-4 space-y-4">
              {detached.map(([id, entry]) => (
                <li
                  key={id}
                  className="flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <p className="font-medium">{entry.doctor.full_name}</p>
                    <p className="text-sm text-muted-foreground">
                      Ngày trong bản nháp tháng {month}/{year}:{" "}
                      {entry.pending.join(", ") || "Không có ngày trực"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={blocked}
                    onClick={() =>
                      dispatchDraft({ type: "discard", scope, id })
                    }
                  >
                    Bỏ bản nháp của {entry.doctor.full_name}
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {doctorsQuery.isLoading ? (
        <div role="status" aria-label="Đang tải danh sách bác sĩ">
          <SkeletonCard />
        </div>
      ) : doctorsQuery.isError ? (
        <Card>
          <CardContent>
            <Message severity="error" text="Lỗi khi tải danh sách bác sĩ." />
            <Button
              type="button"
              variant="outline"
              className="mt-4"
              onClick={() => void doctorsQuery.refetch()}
            >
              Thử lại
            </Button>
          </CardContent>
        </Card>
      ) : !doctors.length ? (
        <Card>
          <CardContent>
            <p className="font-medium">Chưa có bác sĩ đủ điều kiện phân công</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Bác sĩ cần được duyệt, đang hoạt động và có danh tính hợp lệ. Làm
              mới sau khi cập nhật tài khoản trên dentAI.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <CsvImportSection
            key={scheduleKey}
            doctors={doctors}
            year={year}
            month={month}
            monthIndex={monthIndex}
            disabled={!csvImportReady}
            onParsed={handleCsvParsed}
          />
          {csvAppliedBanner && (
            <Message
              severity="info"
              text={`Đã áp dụng ${csvAppliedBanner.count} ngày vào bản nháp. Bấm Lưu tất cả thay đổi để cập nhật lịch.`}
              className="w-full justify-start"
            />
          )}
          {hasScheduleError && (
            <Card>
              <CardContent>
                <Message
                  severity="error"
                  text="Một số lịch bác sĩ chưa tải được. Chỉ phần đã tải thành công được phân công hoặc lưu; phần lỗi và bản nháp vẫn được giữ."
                />
                <p className="mt-2 text-sm">
                  Chưa tải được:{" "}
                  {failedDoctors.map((doctor) => doctor.full_name).join(", ")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  onClick={retrySchedules}
                  disabled={blocked}
                >
                  <RefreshCw size={18} />
                  Thử lại lịch bác sĩ
                </Button>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold">
                    Lịch làm việc tháng {month}/{year}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {doctors.length} bác sĩ đủ điều kiện · {readyIds.size} lịch
                    đã tải. Chọn ngày để xem phân công.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={blocked}
                  onClick={() =>
                    void changeMonth(new Date(), new Date().getDate())
                  }
                >
                  Hôm nay
                </Button>
              </div>
              {allSchedulesLoading && (
                <p role="status" className="mb-4 text-sm text-muted-foreground">
                  Đang tải lịch bác sĩ…
                </p>
              )}
              <Calendar
                inline
                value={
                  selectedDay === null
                    ? null
                    : new Date(year, monthIndex, selectedDay)
                }
                viewDate={new Date(year, monthIndex, 1)}
                onViewDateChange={(event) => void changeMonth(event.value)}
                onChange={(event) => {
                  if (
                    event.value instanceof Date &&
                    event.value.getFullYear() === year &&
                    event.value.getMonth() === monthIndex
                  )
                    setSelectedDay(event.value.getDate());
                }}
                monthNavigator
                yearNavigator
                yearRange={`${year - 3}:${year + 5}`}
                disabled={blocked}
                showOtherMonths={false}
                prevIcon={<ChevronLeft size={18} />}
                nextIcon={<ChevronRight size={18} />}
                monthNavigatorTemplate={(options) => (
                  <Dropdown
                    aria-label="Chọn tháng trực"
                    ariaLabel="Chọn tháng trực"
                    value={monthIndex}
                    options={options.options}
                    onChange={(event) =>
                      void changeMonth(new Date(year, event.value, 1))
                    }
                    disabled={blocked}
                    dropdownIcon={<ChevronDown size={16} />}
                    className="max-w-36"
                  />
                )}
                yearNavigatorTemplate={(options) => (
                  <Dropdown
                    aria-label="Chọn năm trực"
                    ariaLabel="Chọn năm trực"
                    value={year}
                    options={options.options}
                    onChange={(event) =>
                      void changeMonth(new Date(event.value, monthIndex, 1))
                    }
                    disabled={blocked}
                    dropdownIcon={<ChevronDown size={16} />}
                    className="max-w-28"
                  />
                )}
                className="w-full [&_.p-datepicker]:w-full [&_.p-datepicker-calendar]:table-fixed [&_.p-datepicker-calendar_td]:p-1 [&_.p-datepicker-calendar_td>span]:h-auto [&_.p-datepicker-calendar_td>span]:min-h-16 [&_.p-datepicker-calendar_td>span]:w-full [&_.p-datepicker-calendar_td>span]:rounded-lg [&_.p-datepicker-calendar_td>span]:p-1 sm:[&_.p-datepicker-calendar_td>span]:min-h-24"
                dateTemplate={(date) => {
                  const current =
                      date.year === year && date.month === monthIndex,
                    names = current
                      ? (doctorIdsByDay[date.day] ?? []).map(
                          (id) =>
                            doctors.find((doctor) => doctor.doctor_id === id)
                              ?.full_name ?? "",
                        )
                      : [];
                  return (
                    <span
                      data-day={current ? date.day : undefined}
                      title={names.join(", ")}
                      className="flex min-w-0 w-full flex-col items-center gap-1"
                    >
                      <span>{date.day}</span>
                      {current && names.length > 0 && (
                        <>
                          <span className="whitespace-nowrap text-xs font-medium text-primary">
                            {names.length} BS
                          </span>
                          <span className="hidden max-w-full truncate text-[10px] text-primary sm:block">
                            {names[0]}
                          </span>
                        </>
                      )}
                    </span>
                  );
                }}
              />
              <p className="mt-4 text-xs text-muted-foreground">
                BS: số bác sĩ làm việc. Dùng phím mũi tên để chọn ngày; phần chi
                tiết ở dưới.
              </p>
            </CardContent>
          </Card>
          {selectedDay !== null && (
            <SelectedDayPanel
              selectedDay={selectedDay}
              year={year}
              monthIndex={monthIndex}
              today={today}
              workingDoctors={workingDoctorsForDay}
              availableDoctors={availableDoctorsForDay}
              blocked={!csvImportReady}
              readyIds={readyIds}
              loading={allSchedulesLoading && !readyIds.size}
              error={hasScheduleError}
              onAddDoctor={(id) => updateDoctorDay(id, selectedDay, true)}
              onRemoveDoctor={(id) => updateDoctorDay(id, selectedDay, false)}
            />
          )}
          <Card>
            <CardContent>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium">
                    {dirtyDoctors.length
                      ? `Sẵn sàng lưu thay đổi tháng ${month}/${year}`
                      : synchronized
                        ? "Lịch tháng đã được đồng bộ"
                        : "Đang kiểm tra lịch tháng"}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {dirtyDoctors.length
                      ? `${dirtyDoctors.length} bác sĩ · ${dirtyDayCount} ngày thay đổi chưa lưu`
                      : "Chọn ngày và phân công bác sĩ rồi lưu thay đổi."}
                  </p>
                </div>
                <Button
                  type="button"
                  loading={saveMutation.isPending}
                  disabled={
                    !csvImportReady ||
                    !dirtyDoctorIds.some((id) => readyIds.has(id))
                  }
                  onClick={saveSchedules}
                >
                  <Save size={18} />
                  Lưu tất cả thay đổi
                </Button>
              </div>
            </CardContent>
          </Card>
          {saveError && (
            <Message
              severity="error"
              text={saveError}
              className="w-full justify-start"
            />
          )}
          {lastSave && (
            <Card>
              <CardContent>
                <h2 className="mb-4 text-base font-semibold">
                  Kết quả lưu lịch
                </h2>
                <DataTable value={lastSave} dataKey="doctorId" size="small">
                  <Column
                    header="Bác sĩ"
                    body={(outcome: DoctorSaveOutcome) =>
                      doctors.find(
                        (doctor) => doctor.doctor_id === outcome.doctorId,
                      )?.full_name ??
                      currentDraft.detached[outcome.doctorId]?.doctor
                        .full_name ??
                      "Bác sĩ"
                    }
                  />
                  <Column
                    header="Kết quả"
                    body={(outcome: DoctorSaveOutcome) => (
                      <div className="space-y-2">
                        <Tag
                          value={outcome.error ? "Chưa lưu đầy đủ" : "Đã lưu"}
                          severity={outcome.error ? "warning" : "success"}
                        />
                        {outcome.error && (
                          <p className="break-words text-sm">{outcome.error}</p>
                        )}
                      </div>
                    )}
                  />
                </DataTable>
              </CardContent>
            </Card>
          )}
        </>
      )}
      <CsvPreviewDialog
        open={showPreviewDialog}
        result={csvParseResult}
        doctors={csvDoctors}
        month={month}
        year={year}
        onClose={handlePreviewClose}
        onApply={handlePreviewApply}
        busy={checking}
        blocked={csvBlocked}
        note={csvNote}
      />
      <CsvConflictDialog
        open={showConflictDialog}
        conflictCount={conflictCount}
        onClose={handleConflictClose}
        onMerge={() => doApplyCsv("merge")}
        onOverwrite={() => doApplyCsv("overwrite")}
        busy={checking}
      />
    </div>
  );
}
