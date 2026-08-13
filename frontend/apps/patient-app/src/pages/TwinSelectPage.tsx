// apps/patient-app/src/pages/TwinSelectPage.tsx
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTwins } from "../hooks/useChat";
import { api } from "../api";
import { createChatApi } from "@app/api-client";

const chatApi = createChatApi(api);

export default function TwinSelectPage() {
  const { data: twins, isLoading, error } = useTwins();
  const navigate = useNavigate();

  const createSession = useMutation({
    mutationFn: (twinId: string) => chatApi.createSession(twinId),
    onSuccess: (session) => navigate(`/chat/${session.id}`),
    onError: (error) => {
      console.error("Create session error:", error);
      alert("Không thể tạo phiên chat. Vui lòng thử lại.");
    },
  });

  if (isLoading) {
    return (
      <div className="flex justify-center items-center min-h-[200px]">
        <div>Đang tải danh sách bác sĩ AI...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-2xl mx-auto mt-10 p-4">
        <div className="text-red-600 text-center">
          Không thể tải danh sách Digital Twin. Vui lòng thử lại sau.
        </div>
      </div>
    );
  }

  if (!twins?.length) {
    return (
      <div className="max-w-2xl mx-auto mt-10 p-4">
        <div className="text-gray-500 text-center">
          Chưa có Digital Twin nào khả dụng. Vui lòng quay lại sau.
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto mt-10 p-4">
      <h1 className="text-2xl font-bold mb-6 text-center">Chọn Digital Twin</h1>
      <div className="grid gap-4">
        {twins.map((twin) => (
          <button
            key={twin.id}
            onClick={() => createSession.mutate(twin.id)}
            disabled={createSession.isPending}
            className="border border-gray-300 rounded-lg p-4 text-left hover:bg-gray-50 hover:border-blue-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="flex justify-between items-start">
              <div>
                <p className="font-semibold text-lg text-gray-900">{twin.twin_name}</p>
                <p className="text-sm text-gray-600 mt-1">
                  {twin.doctor_full_name} — {twin.specialty}
                </p>
                <p className="text-sm text-yellow-600 mt-2 flex items-center">
                  ★ {twin.rating}/5.0
                </p>
              </div>
              <div className="text-blue-600 font-medium text-sm">
                Chat ngay →
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}