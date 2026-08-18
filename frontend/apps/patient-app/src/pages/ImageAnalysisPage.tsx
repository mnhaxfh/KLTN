// apps/patient-app/src/pages/ImageAnalysisPage.tsx
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { AIResultCard } from "@app/ui";
import { useTwins } from "../hooks/useChat";
import { useUploadImage, validateImageFile } from "../hooks/useMedicalRecord";

// Type đầy đủ cho response từ /ai/upload-image (backend trả thêm ai_result_metadata)
type UploadResult = {
  id: string;
  patient_id: string;
  doctor_id: string;
  twin_id: string | null;
  chat_session_id: string | null;
  ai_diagnosis_text: string | null;
  ai_result_metadata: {
    analyzed_images?: string[];
    confidence?: number;
    key_symptoms?: string[];
    error?: string;
  } | null;
  created_at: string;
};

export default function ImageAnalysisPage() {
  const location = useLocation();
  const state = location.state as { twinId?: string; chatSessionId?: string } | undefined;

  const { data: twins } = useTwins();
  const [twinId, setTwinId] = useState(state?.twinId ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const upload = useUploadImage();

  const handleFileChange = (f: File | undefined) => {
    if (!f) return;
    const err = validateImageFile(f);
    setClientError(err);
    setFile(err ? null : f);
  };

  const handleSubmit = () => {
    if (!file || !twinId) return;
    upload.mutate({ file, twinId, chatSessionId: state?.chatSessionId });
  };

  const isFromChat = !!state?.twinId;
  const result = upload.data as UploadResult | undefined;

  return (
    <div className="max-w-xl mx-auto mt-8 p-4 space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">Phân tích ảnh triệu chứng bằng AI</h1>

      {/* Chọn Twin */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-700">Chọn bác sĩ AI phân tích</label>
        <select
          value={twinId}
          onChange={(e) => setTwinId(e.target.value)}
          disabled={isFromChat}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
        >
          <option value="">-- Chọn Digital Twin --</option>
          {twins?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.twin_name} — {t.specialty} (★ {t.rating})
            </option>
          ))}
        </select>
        {isFromChat && (
          <p className="text-xs text-gray-500">Đã chọn sẵn từ phiên chat</p>
        )}
      </div>

      {/* Upload ảnh */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-700">Chọn ảnh (JPEG/PNG, tối đa 10MB)</label>
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={(e) => handleFileChange(e.target.files?.[0])}
          className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
        />
        {clientError && (
          <p className="text-sm text-red-600 flex items-center gap-1">
            <span>⚠️</span> {clientError}
          </p>
        )}
        {file && !clientError && (
          <p className="text-sm text-green-600 flex items-center gap-1">
            <span>✓</span> {file.name} ({(file.size / 1024 / 1024).toFixed(2)} MB)
          </p>
        )}
      </div>

      {/* Nút phân tích */}
      <button
        onClick={handleSubmit}
        disabled={!file || !twinId || upload.isPending}
        className="w-full bg-blue-600 text-white font-medium py-3 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        {upload.isPending ? (
          <span className="flex items-center justify-center gap-2">
            <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
            </svg>
            Đang phân tích... (có thể mất 10-20s)
          </span>
        ) : (
          "Phân tích ảnh"
        )}
      </button>

      {/* Lỗi upload */}
      {upload.isError && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-sm text-red-700">
            Không thể phân tích ảnh. Vui lòng thử lại hoặc chọn ảnh khác.
          </p>
        </div>
      )}

      {/* Kết quả */}
      {upload.isSuccess && result && (
        <AIResultCard
          imageUrl={result.ai_result_metadata?.analyzed_images?.[0]}
          diagnosisText={result.ai_diagnosis_text ?? "Không có chẩn đoán từ AI."}
          confidence={result.ai_result_metadata?.confidence}
          keySymptoms={result.ai_result_metadata?.key_symptoms}
        />
      )}

      {/* Fallback message khi AI lỗi nhưng upload vẫn thành công */}
      {upload.isSuccess && result?.ai_result_metadata?.error && (
        <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
          <p className="text-sm text-yellow-800">
            ⚠️ AI đang gặp sự cố, nhưng ảnh đã được lưu. Vui lòng thử lại sau.
          </p>
        </div>
      )}
    </div>
  );
}