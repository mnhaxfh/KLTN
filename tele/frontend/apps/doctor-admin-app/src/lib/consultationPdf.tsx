import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { captureTeleSessionOwner, createMedicalRecordApi, fetchTeleAsset, useAuthStore, type MedicalRecordDetailOut } from "@app/api-client";
import { ConsultationReportDocument, paginateConsultationReport, reportImageUrl } from "@app/ui";
import { api } from "../api";
import { loadPdfLibraries } from "./pdfLibraries";

const records = createMedicalRecordApi(api);
const jobs = new Map<string, Promise<MedicalRecordDetailOut>>();
const baseUrl = import.meta.env.VITE_API_BASE_URL || "/api/v1";
const joinUrl = (path: string) => /^https?:\/\//.test(path) ? path : `${baseUrl.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;

function message(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === "string" ? detail : error instanceof Error ? error.message : "PDF chưa được lưu. Vui lòng thử lại từ bệnh án.";
}

async function bounded<T>(work: Promise<T>, milliseconds: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(label)), milliseconds); })]); }
  finally { clearTimeout(timer); }
}

/** This function never diagnoses/completes a visit. Retries concern the PDF only. */
export function ensureConsultationPdf(recordId: string, options: { isCurrent?: () => boolean; appointmentId?: string } = {}) {
  const user = useAuthStore.getState().user;
  const owner = captureTeleSessionOwner();
  const revision = useAuthStore.getState().revision;
  const key = JSON.stringify([owner, revision, user?.id, recordId]);
  const existing = jobs.get(key);
  if (existing) return existing;
  const current = () => !!user && useAuthStore.getState().user?.id === user.id
    && useAuthStore.getState().revision === revision && captureTeleSessionOwner() === owner && (options.isCurrent?.() ?? true);
  const controller = new AbortController();
  const expired = new Error("Quá thời gian tạo/lưu PDF. Vui lòng thử lại từ cửa sổ kết quả.");
  const timer = setTimeout(() => controller.abort(expired), 90_000);
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
  });
  void aborted.catch(() => { /* May abort before the first asynchronous step. */ });
  const wait = <T,>(work: Promise<T>) => Promise.race([work, aborted]);
  const read = async () => {
    const options = { signal: controller.signal, timeout: 15_000 };
    const record = await wait(records.getById(recordId, options));
    requireCurrent();
    return record.pdf_status === "ready"
      ? wait(records.getById(recordId, { ...options, verifyPdf: true }))
      : record;
  };
  const unsubscribe = useAuthStore.subscribe(() => { if (!current()) controller.abort(new Error("Phiên làm việc đã thay đổi.")); });
  const requireCurrent = () => {
    controller.signal.throwIfAborted();
    if (!current()) throw new Error("Phiên làm việc hoặc lịch hẹn đã thay đổi. PDF cũ không được lưu.");
  };
  async function run() {
    requireCurrent();
    const record = await read();
    requireCurrent();
    if (user?.role !== "doctor" || record.doctor_id !== user.id) throw new Error("Chỉ bác sĩ phụ trách được tạo PDF.");
    if (options.appointmentId && record.appointment_id !== options.appointmentId) throw new Error("Bệnh án không thuộc lịch hẹn hiện tại.");
    const source = record.report_source;
    if (!source || source.ready === false || source.snapshot.recordId !== record.id) throw new Error(source?.error || "Chưa đồng bộ được nguồn phiếu. Vui lòng tải lại bệnh án.");
    if (!source.snapshot.patientInfo.fullName.trim() || !source.snapshot.doctorConclusion.trim()) throw new Error("Phiếu chưa đủ thông tin bệnh nhân hoặc kết luận đã lưu.");
    const version = source.version;
    const ready = (value: MedicalRecordDetailOut) => value.report_source?.version === version && value.report_source.ready !== false
      && value.pdf_status === "ready" && value.pdf_source_version === version && !!value.pdf_url;
    if (ready(record)) return record;
    const snapshot = structuredClone(source.snapshot);
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.dataset.reportExport = "true";
    host.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;pointer-events:none;";
    document.body.append(host);
    const root = createRoot(host);
    let imageObjectUrl: string | undefined;
    try {
      const imagePath = reportImageUrl(snapshot);
      if (imagePath) {
        const asset = await wait(bounded(fetchTeleAsset(joinUrl(imagePath), owner, { signal: controller.signal, cache: "no-store" }), 20_000, "Chưa tải được ảnh AI. Vui lòng thử lại PDF."));
        requireCurrent();
        if (!asset.blob) throw new Error("Không tải được đúng ảnh AI của lịch hẹn. PDF chưa được lưu.");
        imageObjectUrl = URL.createObjectURL(asset.blob);
      }
      flushSync(() => root.render(<ConsultationReportDocument snapshot={snapshot} image={imageObjectUrl
        ? <img src={imageObjectUrl} alt="Ảnh phân tích AI đính kèm lịch hẹn" style={{ width: "100%", maxHeight: "70mm", objectFit: "contain" }} /> : undefined} />));
      await wait(bounded(document.fonts.ready, 20_000, "Font của phiếu chưa tải xong. Vui lòng thử lại PDF."));
      for (const image of host.querySelectorAll("img")) {
        await wait(bounded(image.decode(), 20_000, "Ảnh AI chưa giải mã được. PDF chưa được lưu."));
        if (!image.naturalWidth) throw new Error("Ảnh AI không hợp lệ. PDF chưa được lưu.");
      }
      requireCurrent();
      const documentElement = host.querySelector<HTMLElement>("[data-consultation-report]")!;
      const { html2canvas, jsPDF } = await wait(loadPdfLibraries());
      requireCurrent();
      const pages = paginateConsultationReport(documentElement);
      documentElement.style.display = "none";
      const pdf = new jsPDF({ orientation: "p", unit: "mm", format: "a4", compress: true });
      for (const [index, page] of pages.entries()) {
        requireCurrent();
        const canvas = await wait(html2canvas(page, { scale: 2, useCORS: true, allowTaint: false, logging: false }));
        requireCurrent();
        if (index) pdf.addPage();
        pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, 210, 297, undefined, "FAST");
        page.remove();
      }
      const blob = new Blob([pdf.output("arraybuffer")], { type: "application/pdf" });
      if (blob.size > 10 * 1024 * 1024) throw new Error("PDF vượt giới hạn 10 MiB. Chưa lưu file vào hồ sơ.");
      requireCurrent();
      // Verify again after capture; never label old pixels with a new source version.
      const beforeUpload = await read();
      requireCurrent();
      if (beforeUpload.report_source?.version !== version || beforeUpload.report_source.ready === false) throw new Error("Nội dung phiếu đã thay đổi. Vui lòng tạo lại PDF.");
      if (ready(beforeUpload)) return beforeUpload;
      try { await wait(records.uploadPdf(recordId, blob, version, { signal: controller.signal, timeout: 30_000 })); }
      catch (error) {
        requireCurrent();
        // A lost acknowledgement can follow a successful upload. Reconcile first.
        const reconciled = await read().catch(() => null);
        requireCurrent();
        if (reconciled && ready(reconciled)) return reconciled;
        throw new Error(message(error));
      }
      requireCurrent();
      const saved = await read();
      requireCurrent();
      if (!ready(saved)) throw new Error("PDF chưa được xác nhận cho nội dung hiện tại. Vui lòng tải lại bệnh án.");
      return saved;
    } finally {
      root.unmount(); host.remove();
      if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
    }
  }
  const job = run().finally(() => {
    clearTimeout(timer); unsubscribe(); controller.abort();
    if (jobs.get(key) === job) jobs.delete(key);
  });
  jobs.set(key, job);
  return job;
}
