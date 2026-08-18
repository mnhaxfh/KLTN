// apps/patient-app/src/hooks/useChat.ts
import { useState, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

export const chatApi = createChatApi(api);

// Extend ChatMessageOut với id vì backend đã thêm nhưng api.ts codegen cũ chưa update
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

export function useTwins(specialty?: string) {
  return useQuery({
    queryKey: ["twins", specialty],
    queryFn: () => chatApi.listTwins(specialty),
  });
}

export function useChatHistory(sessionId: string) {
  return useQuery({
    queryKey: ["chat", "history", sessionId],
    queryFn: () => chatApi.getHistory(sessionId),
    enabled: !!sessionId,
  });
}

export function useSendMessage(sessionId: string) {
  const queryClient = useQueryClient();
  const [streamingText, setStreamingText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const send = useCallback(
    async (content: string, file?: File) => {
      setIsStreaming(true);
      setStreamingText("");
      setErrorMessage(null);
      const token = localStorage.getItem("access_token");

      // Invalidate history query after 150ms so user's message (saved before LLM stream) shows instantly
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["chat", "history", sessionId] });
      }, 150);

      try {
        await fetchEventSource(`${import.meta.env.VITE_API_BASE_URL}/ai/chat/message`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ session_id: sessionId, content }),

          async onmessage(ev) {
            if (ev.data === "[DONE]") {
              setIsStreaming(false);
              setStreamingText("");

              // Attach file nếu có — lấy id message cuối từ history
              if (file) {
                const history = await chatApi.getHistory(sessionId);
                const lastUserMsg = (history.messages as unknown as ChatMessage[])
                  .reverse()
                  .find((m) => m.role === "user");

                if (lastUserMsg?.id) {
                  await chatApi.attachFile(lastUserMsg.id, file);
                }
              }

              queryClient.invalidateQueries({ queryKey: ["chat", "history", sessionId] });
              return;
            }

            if (ev.data.startsWith("[Lỗi:")) {
              setErrorMessage(ev.data);
            }
            setStreamingText((prev) => prev + ev.data);
          },

          onerror(err) {
            setIsStreaming(false);
            setErrorMessage("Không thể kết nối tới AI Server. Vui lòng kiểm tra lại dịch vụ Ollama/Kaggle.");
            throw err; // BẮT BUỘC throw — không thì fetchEventSource tự retry vô hạn
          },
        });
      } catch (error) {
        setIsStreaming(false);
        console.error("Send message error:", error);
      }
    },
    [sessionId, queryClient]
  );

  return { send, streamingText, isStreaming, errorMessage };
}