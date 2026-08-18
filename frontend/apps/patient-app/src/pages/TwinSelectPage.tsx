// apps/patient-app/src/pages/TwinSelectPage.tsx
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTwins } from "../hooks/useChat";
import { useChatSessionList } from "../hooks/useChatSessionList";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

export default function TwinSelectPage() {
  const { data: twins, isLoading } = useTwins();
  const { addSession } = useChatSessionList();
  const navigate = useNavigate();

  const createSession = useMutation({
    mutationFn: (twinId: string) => chatApi.createSession(twinId),
    onSuccess: (session, twinId) => {
      const twin = twins?.find((t) => t.id === twinId);
      addSession({
        id: session.id,
        twin_id: twinId,
        twin_name: twin?.twin_name ?? "Digital Twin",
        created_at: new Date().toISOString(),
      });
      navigate(`/chat/${session.id}`);
    },
  });

  if (isLoading) return <div className="p-6">Đang tải danh sách bác sĩ AI...</div>;

  return (
    <div className="max-w-xl mx-auto mt-10 grid gap-4 p-4">
      <h1 className="text-lg font-semibold">Chọn bác sĩ AI để bắt đầu</h1>
      {twins?.map((twin) => (
        <button
          key={twin.id}
          onClick={() => createSession.mutate(twin.id)}
          disabled={createSession.isPending}
          className="border rounded p-4 text-left hover:bg-gray-50"
        >
          <p className="font-semibold">{twin.twin_name}</p>
          <p className="text-sm text-gray-500">{twin.doctor_full_name} — {twin.specialty}</p>
          <p className="text-sm text-yellow-600">★ {twin.rating}</p>
        </button>
      ))}
    </div>
  );
}