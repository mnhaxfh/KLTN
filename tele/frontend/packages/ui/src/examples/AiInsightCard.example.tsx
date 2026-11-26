import { AiInsightCard } from "../AiInsightCard";

/** Render inside the app UIProvider; all fixture data stays in this example. */
export function AiInsightCardExample() {
  return <div className="mx-auto max-w-xl"><AiInsightCard
    groups={[
      { key: "symptoms", label: "Triệu chứng", lines: [{ key: "symptom-1", text: "Nội dung triệu chứng minh họa.", origin: "ai" }] },
      { key: "diagnosis", label: "Chẩn đoán sơ bộ", locked: true, lines: [{ key: "diagnosis-1", text: "Nội dung bác sĩ đã kiểm tra.", origin: "doctor_edit" }] },
    ]}
    status={{ label: "Đang lắng nghe", listening: true }} highlightedLineKeys={["symptom-1"]}
    announcement={{ key: "example-1", text: "AI thêm 1 dòng: Triệu chứng" }}
    onInsertLine={() => {}} onInsertAll={() => {}} onEdit={() => {}} onToggleLock={() => {}}
    suggestedQuestions={["Câu hỏi minh họa để bác sĩ tham khảo?"]} />
  </div>;
}
