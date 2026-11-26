import { forwardRef, type ReactNode } from "react";
import type { ReportSnapshot } from "./consultationReport";
import { formatVietnamDateTime } from "./dateTime";

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function reportImageUrl(snapshot: ReportSnapshot) {
  return text(snapshot.aiRecord?.annotatedUrl);
}

function date(value?: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "";
}

/** Shared paper only: callers supply the authorized image and all data/handlers. */
export const ConsultationReportDocument = forwardRef<HTMLElement, {
  snapshot: ReportSnapshot;
  image?: ReactNode;
}>(function ConsultationReportDocument({ snapshot, image }, ref) {
  const patient = snapshot.patientInfo;
  const ai = snapshot.aiRecord;
  const images = object(ai?.meta).images;
  const selected = object(Array.isArray(images) ? images[0] : undefined);
  const detections = Array.isArray(selected.detections) ? selected.detections.map(object) : [];
  const detectionLines = detections.flatMap(item => {
    const fields = [text(item.tooth_fdi) ? `Răng ${text(item.tooth_fdi)}` : "", text(item.label), text(item.condition), text(item.description)].filter(Boolean);
    if (typeof item.mgi_level === "number") fields.push(`MGI: ${item.mgi_level}`);
    if (typeof item.match_score === "number") fields.push(`Khớp: ${Math.round(item.match_score * 100)}%`);
    return fields.length ? [fields.join(" · ")] : [];
  });
  const caption = text(ai?.clinicalCaption) || text(selected.caption);
  const hasAI = !!reportImageUrl(snapshot) || !!caption || detectionLines.length > 0;
  const gender = ({ male: "Nam", female: "Nữ", other: "Khác" } as Record<string, string>)[patient.gender || ""];
  const heading = (label: string) => <h2 data-report-heading="true" style={{ fontSize: 14, margin: "16px 0 8px", fontWeight: 700, borderBottom: "1px solid var(--surface-border)", paddingBottom: 8 }}>{label}</h2>;
  const paragraph = (value: string, key?: string) => <p key={key} data-report-text="true" style={{ margin: "0 0 8px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{value}</p>;
  return <article ref={ref} data-consultation-report="true" className="consultation-report-document"
    style={{ width: "210mm", minHeight: "297mm", boxSizing: "border-box", padding: "12mm 14mm 14mm", background: "var(--surface-card)", color: "var(--text-color)", fontFamily: "var(--font-sans)", fontSize: 14, lineHeight: 1.6 }}>
    <header style={{ borderBottom: "1px solid var(--surface-border)", paddingBottom: 16, marginBottom: 16 }}>
      <p style={{ fontSize: 12, margin: "0 0 8px", color: "var(--text-color-secondary)" }}>dentAI · Tư vấn trực tuyến</p>
      <h1 style={{ fontSize: 20, margin: "0 0 8px", fontFamily: "inherit", textAlign: "center", fontWeight: 700 }}>PHIẾU KẾT QUẢ TƯ VẤN TRỰC TUYẾN</h1>
      {snapshot.appointmentId && <p style={{ margin: 0, fontSize: 12 }}>Mã lịch hẹn: {snapshot.appointmentId}</p>}
      {snapshot.scheduledAt && <p style={{ margin: 0, fontSize: 12 }}>Thời gian tư vấn: {formatVietnamDateTime(snapshot.scheduledAt)}</p>}
    </header>
    {heading("THÔNG TIN BỆNH NHÂN")}
    {paragraph(`Họ và tên: ${patient.fullName}`)}
    {patient.dateOfBirth && paragraph(`Ngày sinh: ${date(patient.dateOfBirth)}`)}
    {gender && paragraph(`Giới tính: ${gender}`)}
    {text(patient.phoneNumber) && paragraph(`Số điện thoại: ${patient.phoneNumber}`)}
    {text(patient.address) && paragraph(`Địa chỉ: ${patient.address}`)}
    {text(snapshot.appointmentReason) && <>{heading("LÝ DO KHÁM")}{paragraph(snapshot.appointmentReason!)}</>}
    {hasAI && <>{heading("KẾT QUẢ PHÂN TÍCH AI ĐÍNH KÈM")}
      {ai?.dentalCaseId != null && paragraph(`Ca dentAI: ${ai.dentalCaseId}`)}
      {reportImageUrl(snapshot) && <div data-report-image="true" style={{ marginBottom: 8 }}>{image}</div>}
      {caption && paragraph(caption)}
      {detectionLines.map((line, index) => paragraph(line, String(index)))}
    </>}
    {text(snapshot.doctorConclusion) && <>{heading("KẾT LUẬN CỦA BÁC SĨ")}{paragraph(snapshot.doctorConclusion)}</>}
    {text(snapshot.prescription) && <>{heading("ĐƠN THUỐC / LỜI DẶN")}{paragraph(snapshot.prescription!)}</>}
    {(snapshot.doctorName || snapshot.reportDate) && <footer style={{ marginTop: 24, textAlign: "right" }}>
      {snapshot.reportDate && <p style={{ margin: "0 0 8px" }}>Ngày tư vấn: {date(snapshot.reportDate)}</p>}
      {snapshot.doctorName && <p style={{ margin: 0, fontWeight: 700 }}>Bác sĩ tư vấn: {snapshot.doctorName}</p>}
    </footer>}
  </article>;
});
