import type { AppointmentCreate } from "@app/api-client";

type PendingRequest = { fingerprint: string; key: string };

const PREFIX = "tele:pending-booking:";
const memory = new Map<string, PendingRequest[]>();
const generations = new Map<string, number>();
let sessionGeneration = 0;

function storage() {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

function scope(identity: string) {
  if (!identity) throw new Error("Vui lòng đăng nhập lại trước khi đặt lịch.");
  return PREFIX + encodeURIComponent(identity);
}

function read(key: string): PendingRequest[] {
  if (memory.has(key)) return memory.get(key)!;
  try {
    const value: unknown = JSON.parse(storage()?.getItem(key) ?? "null");
    if (Array.isArray(value)) {
      const valid = value.filter(
        (item): item is PendingRequest =>
          item !== null &&
          typeof item === "object" &&
          typeof item.fingerprint === "string" &&
          /^[a-f0-9]{64}$/.test(item.fingerprint) &&
          typeof item.key === "string" &&
          /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(item.key),
      );
      memory.set(key, valid);
      return valid;
    }
  } catch {
    // Trình duyệt chặn storage hoặc dữ liệu cũ hỏng: dùng bộ nhớ của phiên hiện tại.
  }
  return memory.get(key) ?? [];
}

function write(key: string, requests: PendingRequest[]) {
  memory.set(key, requests);
  try {
    if (requests.length) storage()?.setItem(key, JSON.stringify(requests));
    else storage()?.removeItem(key);
  } catch {
    // Không biến hạn mức storage thành lỗi đặt lịch; bộ nhớ vẫn giữ khóa để thử lại.
  }
}

async function fingerprint(payload: AppointmentCreate) {
  // Chỉ lưu SHA-256 và khóa ngẫu nhiên, không lưu lý do khám/ca bệnh thô trong storage.
  const normalized = {
    doctor_id: payload.doctor_id.toLowerCase(),
    scheduled_at: new Date(
      /(?:Z|[+-]\d{2}:\d{2})$/i.test(payload.scheduled_at)
        ? payload.scheduled_at
        : `${payload.scheduled_at}+07:00`,
    ).toISOString(),
    reason: payload.reason?.trim() || null,
    chat_session_id: payload.chat_session_id?.toLowerCase() ?? null,
    twin_id: payload.twin_id?.toLowerCase() ?? null,
    medical_record_id: payload.medical_record_id?.toLowerCase() ?? null,
    context_ref: payload.context_ref
      ? {
          case_ref: payload.context_ref.case_ref,
          image_ref: payload.context_ref.image_ref,
        }
      : null,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(normalized));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

export async function getBookingRequestKey(
  identity: string,
  payload: AppointmentCreate,
): Promise<string> {
  const key = scope(identity);
  const ownerGeneration = generations.get(key) ?? 0;
  const ownerSession = sessionGeneration;
  const hash = await fingerprint(payload);
  if (
    ownerSession !== sessionGeneration ||
    ownerGeneration !== (generations.get(key) ?? 0)
  ) {
    throw new Error(
      "Phiên đặt lịch đã thay đổi. Vui lòng thử lại từ tài khoản hiện tại.",
    );
  }
  const requests = read(key);
  const existing = requests.find((request) => request.fingerprint === hash);
  if (existing) return existing.key;
  const request = { fingerprint: hash, key: crypto.randomUUID() };
  write(key, [...requests.slice(-7), request]);
  return request.key;
}

export async function completeBookingRequest(
  identity: string,
  payload: AppointmentCreate,
): Promise<void> {
  const key = scope(identity);
  const ownerGeneration = generations.get(key) ?? 0;
  const ownerSession = sessionGeneration;
  const hash = await fingerprint(payload);
  if (
    ownerSession !== sessionGeneration ||
    ownerGeneration !== (generations.get(key) ?? 0)
  )
    return;
  write(
    key,
    read(key).filter((request) => request.fingerprint !== hash),
  );
}

export function clearBookingRequests(identity: string): void {
  const key = scope(identity);
  generations.set(key, (generations.get(key) ?? 0) + 1);
  write(key, []);
}

if (typeof window !== "undefined") {
  window.addEventListener("tele-session-revoked", () => {
    sessionGeneration += 1;
    memory.clear();
    try {
      const store = storage();
      if (!store) return;
      for (let index = store.length - 1; index >= 0; index -= 1) {
        const key = store.key(index);
        if (key?.startsWith(PREFIX)) store.removeItem(key);
      }
    } catch {
      // Chỉ dọn namespace đặt lịch của Tele.
    }
  });
}
