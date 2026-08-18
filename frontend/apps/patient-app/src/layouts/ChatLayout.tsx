// apps/patient-app/src/layouts/ChatLayout.tsx
import { Outlet } from "react-router-dom";
import ChatSidebar from "../components/ChatSidebar";

export default function ChatLayout() {
    return (
        <div className="flex h-[calc(100vh-64px)]"> {/* trừ chiều cao Navbar, Sprint 2 mục 4.7 */}
            <ChatSidebar />
            <div className="flex-1 overflow-hidden">
                <Outlet />
            </div>
        </div>
    );
}