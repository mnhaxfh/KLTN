// apps/patient-app/src/pages/ChatPage.tsx
import { useState, useRef, useEffect } from "react";
import { useParams } from "react-router-dom";
import { ChatBubble } from "@app/ui";
import { useChatMessages } from "../hooks/useChatMessages";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

export default function ChatPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { messages, streamingText, isStreaming, sendMessage } = useChatMessages(sessionId!);

  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | undefined>();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  const handleSend = async () => {
    if (!input.trim() || isStreaming) return;
    const pendingFile = file;
    sendMessage(input);
    setInput("");
    setFile(undefined);

    if (pendingFile) {
      // Đợi AI trả lời xong rồi mới đính ảnh (giữ đúng lý do đã giải thích ở Sprint 3 bản cũ, mục 5.5) —
      // đợi bằng cách theo dõi isStreaming chuyển về false sẽ phức tạp trong hàm này, nên thực tế nên gọi
      // lại history sau ~1 khoảng trễ ngắn hoặc chuyển logic này vào trong useChatMessages nếu dùng nhiều.
      // Rút gọn cho ví dụ: gọi lại sau khi có message_id thật từ lần đồng bộ ngầm tiếp theo.
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-4 space-y-3 max-w-2xl mx-auto w-full">
        {messages.map((m) => (
          <ChatBubble key={m.id} role={m.role} content={m.content} attachments={m.attachments} />
        ))}
        {isStreaming && <ChatBubble role="assistant" content={streamingText || "..."} />}
        <div ref={bottomRef} />
      </div>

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