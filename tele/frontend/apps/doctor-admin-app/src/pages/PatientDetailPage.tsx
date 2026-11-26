import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useAuthStore, type CompletedAppointmentHistoryOut } from "@app/api-client";
import {
  Badge, Button, Card, CardContent, Clock, ClipboardList, Message, Paginator, SkeletonCard,
  Tabs, TabsContent, TabsList, TabsTrigger, formatVietnamAppointmentDateTime, useUI,
} from "@app/ui";
import { usePatientDetail } from "../hooks/useDoctor";
import PatientAppointmentDetails from "../components/PatientAppointmentDetails";
import ReadOnlyAppointmentReport from "../components/ReadOnlyAppointmentReport";

const PAGE_SIZE = 10;

function CompletedAppointments({ rows, patientId, page, onPageChange }: {
  rows: readonly CompletedAppointmentHistoryOut[];
  patientId: string;
  page: number;
  onPageChange: (page: number) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
  const visibleRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const selected = visibleRows.find(row => row.appointment_id === selectedId);
  useEffect(() => { if (!selected?.record_id) setSelectedId(null); }, [selected]);

  function closeReport() {
    setSelectedId(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  if (!rows.length) return <Message severity="info" text="Chưa có lịch khám nào đã hoàn thành." />;
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">{rows.length} lịch khám</p>
    <ul className="space-y-3">
      {visibleRows.map(row => <li key={row.appointment_id} data-completed-appointment-id={row.appointment_id}>
        <Card>
          <CardContent className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="min-w-0 space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <time dateTime={row.scheduled_at} className="inline-flex items-center gap-1.5 font-semibold">
                  <Clock size={14} aria-hidden />
                  {formatVietnamAppointmentDateTime(row.scheduled_at)}
                </time>
                <Badge variant="success">Hoàn thành</Badge>
              </div>
              {row.doctor_name && <p className="break-words">Bác sĩ {row.doctor_name}</p>}
              {row.reason?.trim() && <p className="whitespace-pre-wrap break-words">
                <span className="text-muted-foreground">Lý do khám </span>{row.reason.trim()}
              </p>}
            </div>
            {row.record_id ? <Button type="button" variant="outline" size="sm" onClick={event => {
              trigger.current = event.currentTarget;
              setSelectedId(row.appointment_id);
            }}>
              <ClipboardList size={15} aria-hidden />Xem kết quả
            </Button> : <span className="text-sm text-muted-foreground">Chưa có kết quả</span>}
          </CardContent>
        </Card>
      </li>)}
    </ul>
    {rows.length > PAGE_SIZE && <Paginator rows={PAGE_SIZE} totalRecords={rows.length}
      first={(safePage - 1) * PAGE_SIZE} onPageChange={event => onPageChange(event.page + 1)} />}
    {selected?.record_id && <ReadOnlyAppointmentReport key={selected.record_id} patientId={patientId}
      row={{ ...selected, record_id: selected.record_id }} onClose={closeReport} />}
  </div>;
}

function PatientWorkspace({ patientId }: { patientId: string }) {
  const doctorId = useAuthStore(state => state.user?.id);
  const query = usePatientDetail(patientId);
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") === "current" ? "current" : "completed";
  const rawPage = Number(params.get("records_page") ?? "1");
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const appointmentId = params.get("appointment_id");
  if (query.isLoading) return <div aria-busy aria-label="Đang tải hồ sơ bệnh nhân"><SkeletonCard /></div>;
  if (query.isError) {
    const status = (query.error as { response?: { status?: number } })?.response?.status;
    return <Card>
      <CardContent className="space-y-3 p-5">
        <Message severity="error" text={status === 403 ? "Bạn không có quyền xem hồ sơ bệnh nhân này."
          : status === 404 ? "Không tìm thấy hồ sơ bệnh nhân."
          : "Không tải được hồ sơ bệnh nhân. Vui lòng thử lại."} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>Thử lại hồ sơ</Button>
          <Button asChild variant="outline"><Link to="/appointments">Về lịch hẹn</Link></Button>
        </div>
      </CardContent>
    </Card>;
  }
  if (!query.data) return <Message severity="info" text="Chưa có dữ liệu hồ sơ bệnh nhân." />;
  const { patient, medical_records: records, completed_appointments: completed = [], appointment_history: history } = query.data;
  const current = appointmentId ? history.find(appointment => appointment.id === appointmentId &&
    appointment.patient_id === patientId && appointment.doctor_id === doctorId &&
    (appointment.status === "confirmed" || appointment.status === "completed")) : undefined;

  return <div className="mx-auto max-w-5xl space-y-4 [&_button]:min-h-11 [&_a.p-button]:min-h-11">
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
        <h1 className="min-w-0 break-words text-xl font-semibold">{patient.full_name || "Hồ sơ bệnh nhân"}</h1>
        <Button asChild variant="outline"><Link to="/appointments">Về lịch hẹn</Link></Button>
      </CardContent>
    </Card>
    <Tabs value={activeTab} onValueChange={tab => setParams(previous => {
      const next = new URLSearchParams(previous);
      if (tab === "current") next.set("tab", "current");
      else next.delete("tab");
      return next;
    })}>
      <TabsList>
        <TabsTrigger value="completed">Hoàn thành</TabsTrigger>
        <TabsTrigger value="current">Hồ sơ hiện tại</TabsTrigger>
      </TabsList>
      <TabsContent value="completed">
        <CompletedAppointments rows={completed} patientId={patientId} page={page} onPageChange={nextPage =>
          setParams(previous => {
            const next = new URLSearchParams(previous);
            next.set("records_page", String(nextPage));
            return next;
          })} />
      </TabsContent>
      <TabsContent value="current">
        {current ? <PatientAppointmentDetails key={current.id} appointment={current} records={records} />
          : <Message severity="info" text="Mở Hồ sơ bệnh nhân từ lịch hẹn cần xem để hiển thị thông tin của ca khám đó." />}
      </TabsContent>
    </Tabs>
  </div>;
}

export default function PatientDetailPage() {
  const { identity } = useUI();
  const { patientId } = useParams<{ patientId: string }>();
  return <PatientWorkspace key={`${identity}:${patientId}`} patientId={patientId!} />;
}
