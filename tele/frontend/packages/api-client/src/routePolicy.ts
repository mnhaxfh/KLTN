/** Active Tele entry points. Retired pages must not be mounted by a router. */
export const TELE_ROUTES = {
  patientHome: "/",
  appointments: "/appointments",
  schedule: "/schedule",
  receptionSchedules: "/receptionist/schedules",
} as const;

export const RETIRED_PATIENT_ROUTES = ["/dashboard", "/chat", "/chat/:sessionId", "/analyze", "/medical-records"];
export const RETIRED_STAFF_ROUTES = ["/doctor/dashboard", "/medical-records", "/admin/doctors"];

/** Only accept local active routes, including clinical detail and call links. */
export function teleEntryTarget(app: "patient" | "staff", role: string, target?: string | null): string {
  const fallback = app === "patient" ? TELE_ROUTES.patientHome
    : role === "admin" ? TELE_ROUTES.receptionSchedules : TELE_ROUTES.appointments;
  const patterns = app === "patient" && role === "patient"
    ? [/^\/$/, /^\/appointments$/, /^\/book$/, /^\/profile$/, /^\/medical-records\/[^/]+$/, /^\/call\/[^/]+$/]
    : app === "staff" && role === "doctor"
      ? [/^\/appointments$/, /^\/schedule$/, /^\/doctor\/patients\/[^/]+$/, /^\/medical-records\/[^/]+$/, /^\/call\/[^/]+$/]
      : app === "staff" && role === "receptionist"
        ? [/^\/appointments$/, /^\/receptionist\/schedules$/]
        : app === "staff" && role === "admin"
          ? [/^\/receptionist\/schedules$/]
        : [];
  if (!target || !target.startsWith("/") || target.startsWith("//") || /[\\\s]/.test(target)) return fallback;
  const url = new URL(target, "https://tele.invalid");
  if (app === "patient" && role === "patient" && url.pathname.replace(/\/$/, "") === "/medical-records") {
    return TELE_ROUTES.appointments;
  }
  return url.origin === "https://tele.invalid" && patterns.some(pattern => pattern.test(url.pathname))
    ? `${url.pathname}${url.search}${url.hash}` : fallback;
}
