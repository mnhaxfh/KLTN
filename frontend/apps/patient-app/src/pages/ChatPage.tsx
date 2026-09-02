// apps/patient-app/src/pages/ChatPage.tsx
import { useState, useRef, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { ChatBubble } from "@app/ui";
import { useChatMessages } from "../hooks/useChatMessages";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

export default function ChatPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { messages, streamingText, isStreaming, sendMessage, showBookingPrompt } =
    useChatMessages(sessionId!);

  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | undefined>();
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  const handleSend = async () => {
    if (!input.trim() || isStreaming) return;
    sendMessage(input);
    setInput("");
    setFile(undefined);
  };

  // Khi bệnh nhân bấm "Đặt lịch từ cuộc trò chuyện":
  // 1. Gọi /extract để AI tóm tắt triệu chứng thành JSON
  // 2. Chuyển sang trang đặt lịch và truyền metadata qua state
  const handleBooking = async () => {
    setIsExtracting(true);
    setExtractError(null);
    try {
      const record = await chatApi.extractTriage(sessionId!);
      // extractTriage trả về MedicalRecordOut — lấy metadata để pre-fill form đặt lịch
      navigate("/book", {
        state: {
          fromChat: true,
          // Tên field khớp với BookAppointmentPage
          chatSessionId: sessionId,
          twinId: record?.twin_id ?? "",
          chiefComplaint: record?.ai_result_metadata?.chief_complaint ?? "",
          suggestedSpecialty: record?.ai_result_metadata?.suggested_specialty ?? "",
          urgencyLevel: record?.ai_result_metadata?.urgency_level ?? "routine",
          aiNote: record?.ai_diagnosis_text ?? "",
          medicalRecordId: record?.id,
        },
      });
    } catch (err) {
      setExtractError("Không thể tổng hợp thông tin. Vui lòng thử lại.");
    } finally {
      setIsExtracting(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Danh sách tin nhắn */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 max-w-2xl mx-auto w-full">
        {messages.map((m) => (
          <ChatBubble key={m.id} role={m.role} content={m.content} attachments={m.attachments} />
        ))}
        {isStreaming && <ChatBubble role="assistant" content={streamingText || "..."} />}
        <div ref={bottomRef} />
      </div>

      {/* Nút đặt lịch — hiện khi bot đề nghị (detect từ BOOKING_TRIGGER) */}
      {showBookingPrompt && (
        <div className="max-w-2xl mx-auto w-full px-4 pb-2">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col gap-2">
            <p className="text-sm text-blue-800 font-medium">
              🩺 Bác sĩ AI đã thu thập đủ thông tin và đề nghị đặt lịch khám.
            </p>
            {extractError && (
              <p className="text-xs text-red-600">{extractError}</p>
            )}
            <button
              onClick={handleBooking}
              disabled={isExtracting || isStreaming}
              className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 rounded-lg text-sm transition-colors flex items-center gap-2 justify-center"
            >
              {isExtracting ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Đang tổng hợp thông tin...
                </>
              ) : (
                "📅 Đặt lịch từ cuộc trò chuyện"
              )}
            </button>
          </div>
        </div>
      )}

      {/* Input gửi tin */}
      <div className="border-t p-4 max-w-2xl mx-auto w-full space-y-2">
        {file && (
          <div className="text-sm text-gray-500 flex items-center gap-2">
            📎 {file.name}
            <button onClick={() => setFile(undefined)} className="text-red-500">✕</button>
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => setFile(e.target.files?.[0])}
            className="hidden"
            id="chat-file-input"
          />
          <label htmlFor="chat-file-input" className="border rounded px-3 py-2 cursor-pointer">📎</label>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            placeholder="Nhắn tin cho bác sĩ AI..."
            className="flex-1 border rounded-full p-2 px-4"
          />
          <button
            onClick={handleSend}
            disabled={isStreaming}
            className="bg-blue-600 text-white rounded-full px-4 disabled:opacity-50"
          >
            {isStreaming ? "..." : "Gửi"}
          </button>
        </div>
      </div>
    </div>
  );
}
