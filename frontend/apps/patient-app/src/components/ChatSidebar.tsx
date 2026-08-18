// apps/patient-app/src/components/ChatSidebar.tsx
import { Link, useParams } from "react-router-dom";
import { useChatSessionList } from "../hooks/useChatSessionList";

export default function ChatSidebar() {
    const { sessions } = useChatSessionList();
    const { sessionId: activeId } = useParams<{ sessionId: string }>();

    return (
        <aside className="w-64 shrink-0 border-r bg-gray-50 h-full flex flex-col">
            <div className="p-3">
                <Link
                    to="/chat"
                    className="block text-center border rounded-lg py-2 text-sm hover:bg-white bg-white shadow-sm"
                >
                    + Cuộc trò chuyện mới
                </Link>
            </div>

            <div className="flex-1 overflow-y-auto px-2 space-y-1">
                {sessions.length === 0 && (
                    <p className="text-xs text-gray-400 text-center mt-6 px-2">Chưa có cuộc trò chuyện nào.</p>
                )}
                {sessions.map((s) => (
                    <Link
                        key={s.id}
                        to={`/chat/${s.id}`}
                        className={`block rounded-lg px-3 py-2 text-sm truncate ${s.id === activeId ? "bg-blue-100 text-blue-800" : "hover:bg-gray-100 text-gray-700"
                            }`}
                        title={s.twin_name}
                    >
                        {s.twin_name}
                    </Link>
                ))}
            </div>
        </aside>
    );
}
