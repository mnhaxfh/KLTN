// apps/patient-app/src/pages/BookAppointmentPage.tsx
import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useTwins } from "../hooks/useChat";
import { useCreateAppointment } from "../hooks/useAppointments";

export default function BookAppointmentPage() {
  const location = useLocation() as { state?: { twinId?: string; chatSessionId?: string; prefillReason?: string } };
  const navigate = useNavigate();

  const { data: twins, isLoading: isTwinsLoading } = useTwins();
  const [twinId, setTwinId] = useState(location.state?.twinId ?? "");
  const [scheduledAt, setScheduledAt] = useState("");
  const [reason, setReason] = useState(location.state?.prefillReason ?? "");
  const createAppointment = useCreateAppointment();

  // Tính giờ địa phương hiện tại theo format YYYY-MM-DDTHH:mm cho input datetime-local
  const minDateTime = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  const selectedTwin = twins?.find((t) => t.id === twinId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTwin || !scheduledAt) return;

    // Lấy doctor_id từ selectedTwin (ưu tiên doctor_id UUID, nếu không fallback id)
    const doctorId = (selectedTwin as any).doctor_id || selectedTwin.id;

    createAppointment.mutate(
      {
        doctor_id: doctorId,
        chat_session_id: location.state?.chatSessionId ? location.state.chatSessionId : undefined,
        scheduled_at: new Date(scheduledAt).toISOString(),
        duration_minutes: 30,
        reason: reason.trim() || undefined,
      },
      {
        onSuccess: () => {
          navigate("/appointments");
        },
      }
    );
  };

  const errorMessage = createAppointment.isError
    ? (createAppointment.error as any)?.response?.data?.detail ||
      createAppointment.error?.message ||
      "Không thể đặt lịch. Vui lòng kiểm tra lại thông tin."
    : null;

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div className="bg-white border rounded-xl p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">➕ Đặt lịch khám bệnh</h1>
        <p className="text-sm text-gray-500 mb-6">
          Chọn bác sĩ và thời gian phù hợp để đăng ký buổi khám trực tuyến.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Bác sĩ phụ trách <span className="text-rose-500">*</span>
            </label>
            {isTwinsLoading ? (
              <p className="text-sm text-gray-400">Đang tải danh sách Bác sĩ...</p>
            ) : (
              <select
                value={twinId}
                onChange={(e) => setTwinId(e.target.value)}
                disabled={Boolean(location.state?.twinId)}
                required
                className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              >
                <option value="">-- Chọn bác sĩ tư vấn --</option>
                {twins?.map((t) => (
                  <option key={t.id} value={t.id}>
                    👨‍⚕️ {t.doctor_full_name} — {t.specialty} (Đánh giá: {t.rating}⭐)
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Thời gian khám <span className="text-rose-500">*</span>
            </label>
            <input
              type="datetime-local"
              value={scheduledAt}
              min={minDateTime}
              onChange={(e) => setScheduledAt(e.target.value)}
              required
              className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
            <p className="text-xs text-gray-400 mt-1">Vui lòng chọn thời gian trong tương lai.</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Lý do khám / Triệu chứng ban đầu
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Mô tả ngắn gọn lý do bạn muốn tham gia khám..."
              className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          {errorMessage && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 p-3.5 rounded-lg text-sm flex items-center gap-2">
              <span>⚠️</span>
              <span>{typeof errorMessage === "string" ? errorMessage : JSON.stringify(errorMessage)}</span>
            </div>
          )}

          <div className="pt-2 flex gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="w-1/3 border border-gray-300 hover:bg-gray-50 text-gray-700 font-medium py-2.5 rounded-lg text-sm transition-colors"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={!twinId || !scheduledAt || createAppointment.isPending}
              className="w-2/3 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-lg text-sm shadow transition-colors disabled:opacity-50"
            >
              {createAppointment.isPending ? "Đang xử lý đặt lịch..." : "Xác nhận đặt lịch"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}