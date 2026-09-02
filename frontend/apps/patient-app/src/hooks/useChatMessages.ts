// apps/patient-app/src/hooks/useChatMessages.ts
import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

// Câu bot nói khi đề nghị đặt lịch — khớp với system prompt mục 3
const BOOKING_TRIGGER = "đặt lịch từ cuộc trò chuyện";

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
        staleTime: 0,
    });

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [streamingText, setStreamingText] = useState("");
    const [isStreaming, setIsStreaming] = useState(false);
    // Khi bot đề nghị đặt lịch → true → ChatPage hiện nút "Đặt lịch từ cuộc trò chuyện"
    const [showBookingPrompt, setShowBookingPrompt] = useState(false);
    const lastSyncedRef = useRef<{ sessionId: string; fingerprint: string } | undefined>(undefined);
    // Chỉ auto-detect 1 lần/session — giống extracted_once trong test_chatbot.py
    const bookingDetectedRef = useRef(false);

    useEffect(() => {
        setMessages([]);
        setStreamingText("");
        setIsStreaming(false);
        setShowBookingPrompt(false);
        bookingDetectedRef.current = false;
        lastSyncedRef.current = undefined;
    }, [sessionId]);

    useEffect(() => {
        if (!history) return;
        const fingerprint = history.messages.map((m) => m.id).join(",");
        const prev = lastSyncedRef.current;
        if (prev?.sessionId === sessionId && prev?.fingerprint === fingerprint) return;
        lastSyncedRef.current = { sessionId, fingerprint };
        setMessages(history.messages as ChatMessage[]);

        // Khi load lại session cũ — kiểm tra xem trong history đã có câu đề nghị đặt lịch chưa
        if (!bookingDetectedRef.current) {
            const hasBookingMsg = (history.messages as ChatMessage[]).some(
                (m) => m.role === "assistant" && m.content.toLowerCase().includes(BOOKING_TRIGGER)
            );
            if (hasBookingMsg) {
                bookingDetectedRef.current = true;
                setShowBookingPrompt(true);
            }
        }
    }, [history, sessionId]);

    const sendMessage = useCallback(
        (content: string) => {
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
                        setMessages((prev) => [...prev, { id: `local-assistant-${Date.now()}`, role: "assistant", content: buffer }]);
                        setStreamingText("");
                        setIsStreaming(false);
                        queryClient.invalidateQueries({ queryKey: ["chat", "history", sessionId] });

                        // Detect booking trigger — y hệt logic BOOKING_TRIGGER trong test_chatbot.py
                        if (!bookingDetectedRef.current && buffer.toLowerCase().includes(BOOKING_TRIGGER)) {
                            bookingDetectedRef.current = true;
                            setShowBookingPrompt(true);
                        }
                        return;
                    }
                    buffer += ev.data;
                    setStreamingText(buffer);
                },

                onerror(err) {
                    setIsStreaming(false);
                    throw err;
                },
            });
        },
        [sessionId, queryClient]
    );

    return { messages, streamingText, isStreaming, sendMessage, showBookingPrompt };
}