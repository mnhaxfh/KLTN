import { useRef, useState } from "react";
import { useAuthStore, logoutToDentAI } from "@app/api-client";
import {
  AlertTriangle,
  Badge,
  Button,
  Card,
  CardContent,
  Message,
} from "@app/ui";

export default function PendingApprovalPage() {
  const user = useAuthStore((state) => state.user);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rejected = user?.approval_status === "rejected";
  async function logout() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await logoutToDentAI(import.meta.env.VITE_DENTAI_WEB_URL || undefined);
    } catch {
      lock.current = false;
      setBusy(false);
      setError("Chưa hoàn tất đăng xuất. Vui lòng thử lại.");
    }
  }
  return (
    <div className="grid min-h-[calc(100dvh-7rem)] place-items-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-4 p-6 text-center">
          <AlertTriangle size={32} className="mx-auto text-warning" />
          <h1 className="text-xl font-semibold">
            {rejected
              ? "Tài khoản chưa được phê duyệt"
              : "Tài khoản đang chờ duyệt"}
          </h1>
          <p className="break-words text-sm text-muted-foreground">
            Xin chào {user?.full_name || user?.email || "bác sĩ"}. Liên hệ quản
            trị viên dentAI để kiểm tra trạng thái tài khoản.
          </p>
          <Badge variant="warning">
            {rejected ? "Chưa được chấp thuận" : "Chờ phê duyệt"}
          </Badge>
          {error && <Message severity="error" text={error} />}
          <Button
            type="button"
            variant="outline"
            loading={busy}
            onClick={() => void logout()}
            className="min-h-11 w-full"
          >
            Đăng xuất
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
