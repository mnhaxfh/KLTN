// packages/api-client/src/appointmentSocket.ts
type AppointmentEvent = { event: string; appointment_id: string };

export function connectAppointmentSocket(
  wsBaseUrl: string,
  onEvent: (data: AppointmentEvent) => void
): WebSocket {
  const token = localStorage.getItem("access_token");
  const socket = new WebSocket(`${wsBaseUrl}/ws/appointments?token=${token}`);

  socket.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data));
    } catch {
      // bỏ qua frame không phải JSON hợp lệ
    }
  };

  return socket;
}