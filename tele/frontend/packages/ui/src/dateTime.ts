const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";
const vietnamAppointmentDate = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VIETNAM_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export function formatVietnamDateTime(value: string | Date) {
  return new Date(value).toLocaleString("vi-VN", {
    timeZone: VIETNAM_TIME_ZONE,
  });
}

export function formatVietnamTime(value: string | Date) {
  return new Date(value).toLocaleTimeString("vi-VN", {
    timeZone: VIETNAM_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatVietnamAppointmentDate(value: string | Date) {
  return vietnamAppointmentDate.format(new Date(value));
}

export function formatVietnamAppointmentDateTime(value: string | Date) {
  return `${formatVietnamTime(value)} · ${formatVietnamAppointmentDate(value)}`;
}
