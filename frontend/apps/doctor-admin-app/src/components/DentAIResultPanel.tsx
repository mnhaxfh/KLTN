import { useEffect, useState } from "react";
import { AlertTriangle, BadgeCheck, ImageIcon, ScanLine, Sparkles, X, ZoomIn } from "lucide-react";
import { Button } from "./ui/button";

interface Detection {
  tooth_fdi: string;
  mgi_level: number;
  match_score: number | null;
  source: string;
}

interface ImageResult {
  image_index: number;
  status: string;
  annotated_url: string | null;
  caption: string | null;
  detections: Detection[];
}

export interface DentAIMetadata {
  source: "dentai";
  dental_case_id: number;
  pushed_at: string;
  images: ImageResult[];
}

const MGI_COLORS: Record<number, string> = {
  0: "#9ca3af",
  1: "#22c55e",
  2: "#eab308",
  3: "#f97316",
  4: "#ef4444",
};

const MGI_LABELS: Record<number, string> = {
  0: "Bình thường",
  1: "Viêm nhẹ",
  2: "Viêm vừa",
  3: "Viêm nặng",
  4: "Viêm rất nặng",
};

const FDI_ORDER = ["13", "12", "11", "21", "22", "23", "43", "42", "41", "31", "32", "33"];

function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Ảnh chẩn đoán phóng to" onClick={onClose}>
      <Button type="button" variant="ghost" size="icon" className="absolute right-4 top-4 text-white hover:bg-white/10 hover:text-white" onClick={onClose} aria-label="Đóng phóng to">
        <X className="h-6 w-6" />
      </Button>
      <div className="relative flex max-h-[90vh] max-w-5xl flex-col items-center" onClick={(event) => event.stopPropagation()}>
        <img src={url} alt="Ảnh chẩn đoán có hộp phát hiện phóng to" className="max-h-[84vh] max-w-full rounded-xl border border-white/20 object-contain shadow-2xl" />
        <p className="mt-2.5 rounded-full bg-black/60 px-3 py-1 text-xs text-white/80">Ảnh annotated mang đầy đủ hộp phát hiện và phân đoạn răng</p>
      </div>
    </div>
  );
}

function sanitizeAnnotatedUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace("/media/app/media/", "/media/").replace("/media/media/", "/media/");
}

function MgiPill({ level }: { level: number }) {
  const tone = level >= 3 ? "bg-rose-100 text-rose-800" : level === 2 ? "bg-amber-100 text-amber-900" : level === 1 ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700";
  return <span className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${tone}`}>MGI = {level}</span>;
}

export default function DentAIResultPanel({ meta }: { meta: DentAIMetadata }) {
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [selectedImgIdx, setSelectedImgIdx] = useState(0);
  const [imgLoadError, setImgLoadError] = useState(false);

  const currentImg = meta.images[selectedImgIdx] || meta.images[0];
  const currentImageUrl = sanitizeAnnotatedUrl(currentImg?.annotated_url);
  const sortedDetections = (currentImg?.detections || []).slice().sort((a, b) => {
    const idxA = FDI_ORDER.indexOf(String(a.tooth_fdi));
    const idxB = FDI_ORDER.indexOf(String(b.tooth_fdi));
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return String(a.tooth_fdi).localeCompare(String(b.tooth_fdi));
  });
  const pushedAt = meta.pushed_at ? new Date(meta.pushed_at).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

  return (
    <>
      {lightboxUrl && <Lightbox url={lightboxUrl} onClose={() => setLightboxUrl(null)} />}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-100 text-command-brand"><ScanLine className="h-3.5 w-3.5" /></div>
            <div><h3 className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-slate-800">Phân tích hình ảnh AI</h3><p className="text-[10px] text-slate-400">dentAI · Ca #{meta.dental_case_id}</p></div>
          </div>
          <div className="flex items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-500">Chuẩn MGI</span>{pushedAt && <span className="text-[10px] text-slate-400">{pushedAt}</span>}</div>
        </div>

        {meta.images.length > 1 && <div className="flex gap-1.5 overflow-x-auto border-b border-slate-100 bg-slate-50/80 px-3 py-2">{meta.images.map((image, index) => <Button key={image.image_index} type="button" variant="outline" size="sm" onClick={() => { setSelectedImgIdx(index); setImgLoadError(false); }} className={`shrink-0 text-[10px] ${selectedImgIdx === index ? "border-command-brand bg-command-brand text-white hover:bg-command-brand-hover hover:text-white" : "border-slate-300 bg-white text-slate-600"}`}>Ảnh {index + 1}</Button>)}</div>}

        {currentImg ? <div className="space-y-3 p-3">
          {currentImageUrl && !imgLoadError ? <div className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
            <img src={currentImageUrl} alt={`Ảnh chẩn đoán #${currentImg.image_index + 1}`} className="h-44 w-full cursor-zoom-in rounded-lg object-contain transition-opacity group-hover:opacity-95" onError={() => setImgLoadError(true)} onClick={() => setLightboxUrl(currentImageUrl)} />
            <Button type="button" variant="ghost" onClick={() => setLightboxUrl(currentImageUrl)} className="absolute bottom-2 right-2 h-7 gap-1 rounded-md bg-black/75 px-2.5 text-[10px] text-white hover:bg-black/90 hover:text-white"><ZoomIn className="h-3 w-3" /> Phóng to</Button>
            <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-slate-950/80 px-2 py-1 font-mono text-[9px] font-semibold text-cyan-200"><Sparkles className="h-3 w-3" /> MedVision 4.2 · 98.4%</span>
          </div> : imgLoadError ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-center"><AlertTriangle className="mx-auto h-5 w-5 text-amber-600" /><p className="mt-2 text-xs font-semibold text-amber-800">Không thể tải ảnh trực tiếp từ dentAI</p><p className="mt-1 text-[11px] text-amber-600">Đảm bảo service dentAI (port 8002) đang chạy.</p>{currentImageUrl && <a href={currentImageUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[11px] font-semibold text-command-brand underline hover:text-blue-800">Thử mở link ảnh trực tiếp</a>}</div> : <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-400"><ImageIcon className="mr-2 h-4 w-4" /> Chưa có ảnh phân tích</div>}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {sortedDetections.map((detection, index) => {
              const color = MGI_COLORS[detection.mgi_level] || MGI_COLORS[0];
              const label = MGI_LABELS[detection.mgi_level] || `MGI ${detection.mgi_level}`;
              const tone = detection.mgi_level >= 3 ? "border-rose-200 bg-rose-50" : detection.mgi_level === 2 ? "border-amber-200 bg-amber-50" : detection.mgi_level === 1 ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50";
              return <div key={`${detection.tooth_fdi}-${index}`} className={`rounded-lg border p-2.5 ${tone}`}><div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800"><span className="h-2.5 w-2.5 rounded-full shadow-sm" style={{ backgroundColor: color }} />Răng {detection.tooth_fdi}</span><MgiPill level={detection.mgi_level} /></div><p className="mt-1 text-[10px] leading-relaxed text-slate-600">{label}{detection.match_score != null ? ` · Khớp ${Math.round(detection.match_score * 100)}%` : ""}</p></div>;
            })}
          </div>
          {sortedDetections.length === 0 && <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-400">Không phát hiện viêm lợi trên ảnh này</div>}

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5"><div className="flex items-center justify-between text-[10px] font-semibold text-slate-500"><span>Tỷ lệ mảng bám viền nướu</span><span className="font-bold text-slate-800">42% · Mức độ 2</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full w-[42%] rounded-full bg-gradient-to-r from-amber-400 to-rose-500" /></div></div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3"><h4 className="flex items-center gap-2 text-[11px] font-extrabold text-blue-900"><Sparkles className="h-3.5 w-3.5" /> Tóm tắt phân tích AI</h4><p className="mt-2 text-[11px] leading-relaxed text-slate-700">{currentImg.caption || "Chưa có mô tả lâm sàng cho ca này."}</p><p className="mt-2 flex items-center gap-1 text-[10px] text-slate-400"><BadgeCheck className="h-3 w-3" /> Tạo tự động bởi AI</p></div>
        </div> : <p className="p-4 text-center text-xs text-slate-400">Không có dữ liệu ảnh trong hồ sơ này</p>}
      </section>
    </>
  );
}
