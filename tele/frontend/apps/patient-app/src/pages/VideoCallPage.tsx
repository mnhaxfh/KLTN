import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, CardContent, CallStage, Message, SkeletonCard, useUI, observeJoinWindow, useJoinWindowRefresh } from "@app/ui";
import { api } from "../api";
import { createVideoApi, createAppointmentApi } from "@app/api-client";
import { useVideoCall } from "../hooks/useVideoCall";

const videoApi = createVideoApi(api);
const appointmentApi = createAppointmentApi(api);
function PatientCall() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const { identity } = useUI();
  const queryClient = useQueryClient();
  const joinAllowed = useRef(false);
  const roomSnapshotRef = useRef<object | null>(null);
  const [rejectedSnapshot, setRejectedSnapshot] = useState<object | null>(null);
  const call = useVideoCall(appointmentId!, {
    canJoin: () => joinAllowed.current,
    onJoinRejected: () => {
      // Query giữ dữ liệu cũ khi đang tải lại. Khóa ngay dữ liệu vừa bị từ chối,
      // chờ GET thành công trả về trạng thái mới từ máy chủ.
      joinAllowed.current = false;
      setRejectedSnapshot(roomSnapshotRef.current);
      void queryClient.invalidateQueries({ queryKey: ["video", "room", appointmentId, identity] });
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId, identity] });
      void queryClient.invalidateQueries({ queryKey: ["appointments"] });
    },
  });
  const appointment = useQuery({
    queryKey: ["appointment", appointmentId, identity],
    queryFn: ({ signal }) => appointmentApi.getById(appointmentId!, signal),
    enabled: Boolean(appointmentId),
  });
  const room = useQuery({
    queryKey: ["video", "room", appointmentId, identity],
    queryFn: ({ signal }) => observeJoinWindow(() => videoApi.getRoomStatus(appointmentId!, signal)),
    refetchInterval: call.status === "idle" || call.status === "error" ? 4000 : false,
    enabled: Boolean(appointmentId),
  });
  roomSnapshotRef.current = room.data ?? null;
  const sameRevision = appointment.data?.schedule_revision == null || room.data?.value.schedule_revision == null
    || appointment.data.schedule_revision === room.data.value.schedule_revision;
  joinAllowed.current = Boolean(appointment.data && room.data?.value.can_join && sameRevision
    && room.data !== rejectedSnapshot && !appointment.isError && !room.isError);
  const refetchAppointment = appointment.refetch;
  useEffect(() => { if (!sameRevision) void refetchAppointment(); }, [sameRevision, refetchAppointment]);
  useJoinWindowRefresh(room.data, room.refetch, call.status === "idle" || call.status === "error");
  const refetchRoom = room.refetch;
  useEffect(() => { if (call.status === "ended") void refetchRoom(); }, [call.status, refetchRoom]);
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Card><CardContent className="space-y-2 p-5">
        <h1 className="text-xl font-semibold">Tư vấn khám bệnh trực tuyến</h1>
        {appointment.isLoading ? <SkeletonCard /> : appointment.isError ? <div className="space-y-2">
          <Message severity="error" text="Không tải được thông tin lịch hẹn." />
          <Button type="button" variant="outline" onClick={() => void appointment.refetch()} className="min-h-11">Thử lại lịch hẹn</Button>
        </div> : appointment.data ? <p className="break-words text-sm text-muted-foreground">
          Bác sĩ: <strong>{appointment.data.doctor_name || "Chưa có tên"}</strong> · Lý do khám: {appointment.data.reason || "Khám tổng quát"}
        </p> : <Message severity="info" text="Chưa có thông tin lịch hẹn." />}
        {room.isError && <div className="space-y-2">
          <Message severity="error" text="Không tải được trạng thái phòng gọi." />
          <Button type="button" variant="outline" onClick={() => void room.refetch()} className="min-h-11">Thử lại phòng gọi</Button>
        </div>}
      </CardContent></Card>
      <CallStage {...call} otherRole="Bác sĩ" canJoin={joinAllowed.current} joinWindow={room.data?.value} joinBlockReason={room.data?.value.join_block_reason} onBack={() => navigate("/appointments")} />
    </div>
  );
}
export default function VideoCallPage() {
  const { identity } = useUI();
  const { appointmentId } = useParams<{ appointmentId: string }>();
  return <PatientCall key={`${identity}:${appointmentId}`} />;
}
