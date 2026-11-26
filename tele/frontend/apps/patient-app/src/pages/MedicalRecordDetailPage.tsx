import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import {
  Button,
  Card,
  CardContent,
  Message,
  SkeletonCard,
  FileText,
  useUI,
  ConsultationReportView,
} from "@app/ui";
import { useMedicalRecordDetail } from "../hooks/useMedicalRecords";
import { createMedicalRecordApi, useAuthStore } from "@app/api-client";
import { api } from "../api";

const medicalRecordApi = createMedicalRecordApi(api);
function MedicalRecordView() {
  const { id } = useParams<{ id: string }>();
  const userId = useAuthStore(state => state.user?.id);
  const client = useQueryClient();
  const query = useMedicalRecordDetail(id!);
  const [showPdf, setShowPdf] = useState(false);
  if (query.isLoading)
    return (
      <div aria-busy aria-label="Đang tải bệnh án">
        <SkeletonCard />
      </div>
    );
  if (query.isError)
    return (
      <div className="space-y-3">
        <Message severity="error" text="Không thể xem bệnh án này." />
        <Button variant="outline" onClick={() => void query.refetch()}>
          Thử lại
        </Button>
      </div>
    );
  if (!query.data)
    return <Message severity="info" text="Chưa có dữ liệu bệnh án." />;
  const record = query.data;
  return (
    <div className="space-y-4 [&_button]:min-h-11">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h1 className="text-xl font-semibold">
            Bệnh án ngày{" "}
            {new Date(record.created_at).toLocaleDateString("vi-VN", {
              timeZone: "Asia/Ho_Chi_Minh",
            })}
          </h1>
          {record.report_source && (
            <Button
              onClick={() => setShowPdf(true)}
              aria-label="Xem phiếu tư vấn"
            >
              <FileText size={16} />
              Xem phiếu tư vấn
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2 p-5">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Nhận định sơ bộ từ AI
          </h2>
          <p className="whitespace-pre-wrap break-words text-sm">
            {record.ai_diagnosis_text || "Chưa có nhận định AI."}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-3 p-5">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Kết luận chính thức từ bác sĩ
          </h2>
          {record.doctor_diagnosis ? (
            <>
              <p className="whitespace-pre-wrap break-words text-sm">
                {record.doctor_diagnosis}
              </p>
              {record.prescription && (
                <div>
                  <h3 className="text-sm font-medium">Đơn thuốc / Lời dặn</h3>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                    {record.prescription}
                  </p>
                </div>
              )}
            </>
          ) : (
            <Message severity="info" text="Đang chờ bác sĩ xác nhận." />
          )}
        </CardContent>
      </Card>
      {!record.pdf_url && <Message severity="info" text={record.pdf_status === "legacy_unverified"
        ? "Phiếu cũ chưa xác minh phiên bản. Vui lòng liên hệ bác sĩ để tạo lại phiếu từ kết luận hiện tại."
        : "Chưa có PDF cho kết luận hiện tại. Bác sĩ cần tạo hoặc tạo lại phiếu tư vấn."} />}
      {record.report_source && (
        <ConsultationReportView
          open={showPdf}
          onClose={() => setShowPdf(false)}
          source={record.report_source}
          apiBaseUrl={import.meta.env.VITE_API_BASE_URL || "/api/v1"}
          onRetry={() => void query.refetch()}
          onRefreshRecord={async signal => {
            const fresh = await medicalRecordApi.getById(record.id, { signal });
            signal.throwIfAborted();
            if (fresh.id !== record.id) return null;
            client.setQueryData(["medical-records", record.id, userId], fresh);
            return fresh.report_source;
          }}
          legacyPdf={record.pdf_status === "legacy_ready"}
          pdfUrl={(record.pdf_status === "ready" || record.pdf_status === "legacy_ready") && record.pdf_url ? medicalRecordApi.getPdfServeUrl(
            import.meta.env.VITE_API_BASE_URL || "/api/v1",
            record.id,
            record.pdf_source_version,
          ) : undefined}
        />
      )}
    </div>
  );
}

export default function MedicalRecordDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { identity } = useUI();
  return <MedicalRecordView key={`${identity}:${id}`} />;
}
