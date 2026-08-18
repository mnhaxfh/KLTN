// apps/patient-app/src/hooks/useChatMessages.ts
import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

interface ChatMessage {
    id: string;
    role: "user" | "assistant";
    content: string;
    attachments?: { file_url: string; file_type: string }[];
}

export function useChatMessages(sessionId: string) {
    const queryClient = useQueryClient();

    const { data: history } = useQuery({
        queryKey: ["chat", "history", sessionId],
        queryFn: () => chatApi.getHistory(sessionId),
        enabled: !!sessionId,
    });

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [streamingText, setStreamingText] = useState("");
    const [isStreaming, setIsStreaming] = useState(false);
    const lastSyncedRef = useRef<string | undefined>(undefined); // tránh đồng bộ lại nếu dữ liệu y hệt lần trước

    // Đồng bộ 1 chiều từ server → local, CHỈ khi có dữ liệu mới thật sự (so sánh qua id message cuối cùng).
    // Không chạy lại giữa lúc đang stream (vì `history` object không đổi reference cho tới khi bị invalidate).
    useEffect(() => {
        if (!history) return;
        const fingerprint = history.messages.map((m) => m.id).join(",");
        if (fingerprint === lastSyncedRef.current) return; // dữ liệu giống hệt lần trước — không ghi đè
        lastSyncedRef.current = fingerprint;
        setMessages(history.messages);
    }, [history]);

    // Đổi sang phiên chat khác (bấm session khác ở sidebar) → reset state cục bộ, không giữ tin của phiên cũ
    useEffect(() => {
        setMessages([]);
        setStreamingText("");
        lastSyncedRef.current = undefined;
    }, [sessionId]);

    const sendMessage = useCallback(
        (content: string) => {
            // 1. Hiện NGAY tin nhắn user vừa gõ — không đợi network, không đợi refetch
            const optimisticUserMsg: ChatMessage = { id: `local-${Date.now()}`, role: "user", content };
            setMessages((prev) => [...prev, optimisticUserMsg]);
            setStreamingText("");
            setIsStreaming(true);

            const token = localStorage.getItem("access_token");
            let buffer = "";

            fetchEventSource(`${import.meta.env.VITE_API_BASE_URL}/ai/chat/message`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify({ session_id: sessionId, content }),

                onmessage(ev) {
                    if (ev.data === "[DONE]") {
                        // 2. Chốt câu trả lời AI vào state cục bộ NGAY — không chờ history refetch mới hiện
                        setMessages((prev) => [...prev, { id: `local-assistant-${Date.now()}`, role: "assistant", content: buffer }]);
                        setStreamingText("");
                        setIsStreaming(false);
                        // 3. Đồng bộ ngầm với server để lấy id thật (cần cho việc đính ảnh, Sprint 3 cũ mục 5.5) —
                        //    useEffect ở trên sẽ thay thế state tạm bằng dữ liệu thật khi query này về, không gây giật/mất tin
                        queryClient.invalidateQueries({ queryKey: ["chat", "history", sessionId] });
                        return;
                    }
                    buffer += ev.data;
                    setStreamingText(buffer);
                },

                onerror(err) {
                    setIsStreaming(false);
                    throw err; // bắt buộc throw — xem giải thích ở Sprint 3 bản cũ, mục 5.3
                },
            });
        },
        [sessionId, queryClient]
    );

    return { messages, streamingText, isStreaming, sendMessage };
}