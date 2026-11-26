import { useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  CardContent,
  Textarea,
  Message,
  SkeletonCard,
  FileText,
  FilePlus2,
  useUI,
} from "@app/ui";
import {
  useAuthStore,
  createMedicalRecordApi,
} from "@app/api-client";
import {
  useMedicalRecordDetail,
  useUpdateMedicalRecord,
} from "../hooks/useMedicalRecords";
import DentAIResultPanel, {
  type DentAIMetadata,
} from "../components/DentAIResultPanel";
import ConsultationReportA4Modal from "../components/ConsultationReportA4Modal";
import { useConsultationPdf } from "../hooks/useConsultationPdf";
import { api } from "../api";

const medicalRecordApi = createMedicalRecordApi(api);
type Draft = { diagnosis: string; prescription: string };
function RecordWorkspace() {
  const { id } = useParams<{ id: string }>();
  const { notify, confirm } = useUI();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((state) => state.user);
  const query = useMedicalRecordDetail(id!);
  const record = query.data;
  const update = useUpdateMedicalRecord(id!);
  const consultationPdf = useConsultationPdf();
  const pending = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [showA4, setShowA4] = useState(false);
  const owner = Boolean(currentUser && record?.doctor_id === currentUser.id);
  const diagnosis = draft?.diagnosis ?? record?.doctor_diagnosis ?? "";
  const prescription = draft?.prescription ?? record?.prescription ?? "";
  const dirty =
    diagnosis !== (record?.doctor_diagnosis ?? "") ||
    prescription !== (record?.prescription ?? "");
  if (query.isLoading)
    return (
      <div aria-busy aria-label="Đang tải bệnh án">
        <SkeletonCard />
      </div>
    );
  if (query.isError)
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <Message
            severity="error"
            text={
              (query.error as { response?: { status?: number } })?.response
                ?.status === 403
                ? "Bạn không có quyền xem bệnh án này."
                : "Không tải được bệnh án. Vui lòng thử lại."
            }
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => void query.refetch()}
          >
            Thử lại bệnh án
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/appointments")}
          >
            Về lịch hẹn
          </Button>
        </CardContent>
      </Card>
    );
  if (!record)
    return <Message severity="info" text="Chưa có dữ liệu bệnh án." />;
  const currentRecord = record;
  const meta = record.ai_result_metadata as DentAIMetadata | null | undefined;
  const isDentAI = meta?.source === "dentai";
  const hasPdf = Boolean(record.pdf_url);
  const report = record.report_source?.snapshot;
  const canCreatePdf = !dirty && !update.isPending && !consultationPdf.pending && !!record.report_source;
  async function save() {
    if (pending.current || !owner || query.isFetching) return;
    if (!diagnosis.trim()) {
      setError("Vui lòng nhập chẩn đoán trước khi lưu bệnh án.");
      return;
    }
    pending.current = true;
    setError("");
    try {
      const saved = await update.mutateAsync({
        doctor_diagnosis: diagnosis,
        prescription,
      });
      queryClient.setQueryData(
        ["medical-records", currentRecord.id, currentUser?.id],
        saved,
      );
      setDraft(null);
      const pdfSaved = await consultationPdf.run(saved.id, saved.appointment_id ?? undefined);
      notify({ severity: pdfSaved ? "success" : "warn", summary: pdfSaved ? "Đã lưu bệnh án và PDF" : "Đã lưu kết luận, PDF chưa lưu" });
    } catch (failure) {
      const detail = (failure as { response?: { data?: { detail?: unknown } } })
        ?.response?.data?.detail;
      setError(
        typeof detail === "string"
          ? detail
          : "Không lưu được bệnh án. Nội dung đang nhập đã được giữ để thử lại.",
      );
    } finally {
      pending.current = false;
    }
  }
  async function back() {
    if (
      dirty &&
      !(await confirm({
        header: "Rời bệnh án",
        message: "Có thay đổi chưa lưu. Bạn có muốn rời trang?",
        acceptLabel: "Rời trang",
        rejectLabel: "Ở lại",
      }))
    )
      return;
    navigate(`/doctor/patients/${currentRecord.patient_id}`);
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 [&_button]:min-h-11">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h1 className="text-xl font-semibold">
            Bệnh án ngày{" "}
            {new Date(record.created_at).toLocaleDateString("vi-VN", {
              timeZone: "Asia/Ho_Chi_Minh",
            })}
          </h1>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={update.isPending || consultationPdf.pending}
              onClick={() => void back()}
            >
              Về hồ sơ bệnh nhân
            </Button>
            {hasPdf ? (
              <Button
                type="button"
                onClick={() => setShowA4(true)}
                aria-label="Xem phiếu tư vấn A4"
              >
                <FileText size={16} /> Xem phiếu A4
              </Button>
            ) : record.report_source ? (
              <Button
                type="button"
                disabled={owner && !canCreatePdf}
                onClick={() => setShowA4(true)}
                aria-label={owner ? "Tạo phiếu tư vấn A4" : "Xem phiếu tư vấn A4"}
              >
                <FilePlus2 size={16} /> {owner ? "Tạo phiếu A4" : "Xem phiếu A4"}
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
      {owner && !hasPdf && dirty && (
        <Message
          severity="info"
          text="Lưu thay đổi trước khi tạo phiếu A4 để phiếu khớp với bệnh án."
        />
      )}
      {isDentAI && meta && <DentAIResultPanel key={record.id} meta={meta} />}
      <Card>
        <CardContent className="space-y-2 p-5">
          <h2 className="text-base font-semibold">
            {isDentAI ? "Tóm tắt chẩn đoán AI" : "Nhận định AI"}
          </h2>
          <p className="whitespace-pre-wrap break-words text-sm">
            {record.ai_diagnosis_text || "Chưa có nhận định AI."}
          </p>
          {!isDentAI &&
            typeof record.ai_result_metadata?.confidence === "number" && (
              <p className="text-sm text-muted-foreground">
                Độ tin cậy AI:{" "}
                {Math.round(record.ai_result_metadata.confidence * 100)}%
              </p>
            )}
          <p className="text-xs text-muted-foreground">
            Kết quả AI dùng để tham khảo, bác sĩ kiểm tra và xác nhận.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-4 p-5">
          <h2 className="text-base font-semibold">Kết luận của bác sĩ</h2>
          {!owner && (
            <Message
              severity="info"
            text="Bệnh án ở chế độ chỉ đọc; chỉ bác sĩ phụ trách được chỉnh sửa."
            />
          )}
          <Textarea
            label="Chẩn đoán chính thức"
            aria-required={owner}
            readOnly={!owner}
            disabled={update.isPending || consultationPdf.pending}
            value={diagnosis}
            onChange={(event) =>
              setDraft({ diagnosis: event.target.value, prescription })
            }
            rows={5}
            maxLength={10000}
          />
          <Textarea
            label="Đơn thuốc / Lời dặn"
            readOnly={!owner}
            disabled={update.isPending || consultationPdf.pending}
            value={prescription}
            onChange={(event) =>
              setDraft({ diagnosis, prescription: event.target.value })
            }
            rows={4}
            maxLength={10000}
          />
          {error && <Message severity="error" text={error} />}
          {owner && (
            <Button
              type="button"
              disabled={!dirty || !diagnosis.trim() || query.isFetching || consultationPdf.pending}
              loading={update.isPending || consultationPdf.pending}
              onClick={() => void save()}
            >
              Lưu thay đổi
            </Button>
          )}
        </CardContent>
      </Card>
      {!hasPdf && <Message severity="info" text={record.pdf_status === "legacy_unverified"
        ? "Phiếu cũ chưa xác minh phiên bản. Bản lưu được giữ nguyên; cần tạo lại PDF để dùng làm kết quả hiện tại."
        : "Chưa có PDF cho nội dung bệnh án hiện tại. Hãy tạo lại phiếu sau khi lưu thay đổi."} />}
      {consultationPdf.error && <Message severity="warn" text={consultationPdf.error} />}
      {showA4 && (
        <ConsultationReportA4Modal
          isOpen
          onClose={() => setShowA4(false)}
          patientInfo={report?.patientInfo ?? { fullName: "", patientId: record.patient_id }}
          appointmentReason={report?.appointmentReason}
          appointmentId={record.appointment_id ?? undefined}
          scheduledAt={report?.scheduledAt}
          doctorConclusion={record.doctor_diagnosis ?? ""}
          doctorName={report?.doctorName ?? undefined}
          recordId={record.id}
          pdfUrl={
            hasPdf
              ? medicalRecordApi.getPdfServeUrl(
                  import.meta.env.VITE_API_BASE_URL || "/api/v1",
                  record.id,
                  record.pdf_source_version,
                )
              : undefined
          }
          viewOnly={!owner || dirty}
          onPdfSaved={() => {
            queryClient.invalidateQueries({ queryKey: ["medical-records"] });
            setShowA4(false);
          }}
        />
      )}
    </div>
  );
}
export default function MedicalRecordDetailPage() {
  const { identity } = useUI();
  const { id } = useParams<{ id: string }>();
  return <RecordWorkspace key={`${identity}:${id}`} />;
}
