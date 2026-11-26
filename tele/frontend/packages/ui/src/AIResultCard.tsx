// packages/ui/src/AIResultCard.tsx
import { AuthenticatedImage } from "./AuthenticatedImage";

export function AIResultCard({
  imageUrl,
  diagnosisText,
  confidence,
  keySymptoms,
  apiBaseUrl,
}: {
  imageUrl?: string;
  diagnosisText: string;
  confidence?: number;
  keySymptoms?: string[];
  apiBaseUrl: string;
}) {
  return (
    <div className="border rounded-lg p-4 space-y-3 bg-white">
      {imageUrl && (
        <AuthenticatedImage apiBaseUrl={apiBaseUrl} src={imageUrl} alt="Ảnh đã phân tích" className="w-full max-h-64 object-contain rounded bg-gray-50" />
      )}

      <div>
        <p className="text-sm font-medium text-gray-500">Nhận định sơ bộ từ AI</p>
        <p className="whitespace-pre-wrap">{diagnosisText}</p>
      </div>

      {typeof confidence === "number" && (
        <div>
          <div className="flex justify-between text-sm text-gray-500 mb-1">
            <span>Độ tin cậy</span>
            <span>{Math.round(confidence * 100)}%</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2">
            <div className="bg-blue-600 h-2 rounded-full" style={{ width: `${confidence * 100}%` }} />
          </div>
        </div>
      )}

      {keySymptoms && keySymptoms.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {keySymptoms.map((s, i) => (
            <span key={i} className="text-xs bg-yellow-50 text-yellow-800 rounded-full px-2 py-1">
              {s}
            </span>
          ))}
        </div>
      )}

      <p className="text-xs text-gray-400">
        Đây là gợi ý sơ bộ từ AI, không thay thế chẩn đoán chính thức của bác sĩ.
      </p>
    </div>
  );
}
