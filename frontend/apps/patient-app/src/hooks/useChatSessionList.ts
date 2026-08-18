// apps/patient-app/src/hooks/useChatSessionList.ts
import { useState, useCallback, useEffect } from "react";

const STORAGE_KEY = "chat_sessions";

export interface ChatSessionSummary {
    id: string;
    twin_id: string;
    twin_name: string;
    created_at: string;
}

function readFromStorage(): ChatSessionSummary[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

export function useChatSessionList() {
    const [sessions, setSessions] = useState<ChatSessionSummary[]>(readFromStorage);

    const addSession = useCallback((session: ChatSessionSummary) => {
        setSessions((prev) => {
            const next = [session, ...prev.filter((s) => s.id !== session.id)];
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            return next;
        });
    }, []);

    // Đồng bộ nếu người dùng mở 2 tab cùng lúc và tạo session ở tab kia
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key === STORAGE_KEY) setSessions(readFromStorage());
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);

    return { sessions, addSession };
}