// apps/patient-app/src/pages/ChatPage.tsx
import { useState, useRef, useEffect } from "react";
import { useParams } from "react-router-dom";
import { ChatBubble } from "@app/ui";
import { useChatHistory, useSendMessage } from "../hooks/useChat";

type ChatMessage = {
  id: string;
  role: string;
  content: string;
  read_at: string | null;
  created_at: string;
  attachments: Array<{
    id: string;
    message_id: string;
    file_url: string;
    file_type: string;
    file_size: number | null;
  }>;
};

export default function ChatPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { data: history } = useChatHistory(sessionId!);
  const { send, streamingText, isStreaming } = useSendMessage(sessionId!);

  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | undefined>();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history, streamingText]);

  const handleSend = () => {
    if (!input.trim() || isStreaming) return;
    send(input, file);
    setInput("");
    setFile(undefined);
  };

  const messages = (history?.messages as unknown as ChatMessage[]) || [];

  return (
    <div className="flex flex-col h-[calc(100vh-120px)] max-w-4xl mx-auto">
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((message) => (
          <ChatBubble
            key={message.id}
            role={message.role as "user" | "assistant"}
            content={message.content}
            attachments={message.attachments}
          />
        ))}
        {isStreaming && <ChatBubble role="assistant" content={streamingText || "..."} />}
        <div ref={bottomRef} />
      </div>

      <div className="border-t bg-white p-4 space-y-2">
        {file && (
          <div className="text-sm text-gray-500 flex items-center gap-2">
            📎 {file.name}
            <button onClick={() => setFile(undefined)} className="text-red-500 hover:text-red-700">
              ✕
            </button>
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setFile(e.target.files?.[0])}
            className="hidden"
            id="chat-file-input"
          />
          <label
            htmlFor="chat-file-input"
            className="border border-gray-300 rounded px-3 py-2 cursor-pointer hover:bg-gray-50 text-sm"
          >
            📎
          </label>

          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSend()}
            placeholder="Mô tả triệu chứng hoặc đặt câu hỏi..."
            className="flex-1 border border-gray-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleSend}
            disabled={isStreaming || !input.trim()}
            className="bg-blue-600 text-white rounded px-4 py-2 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isStreaming ? "..." : "Gửi"}
          </button>
        </div>
      </div>
    </div>
  );
}