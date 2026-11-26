import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { AppointmentCreate } from "@app/api-client";

type BookingRequests = typeof import("../src/lib/bookingRequest.ts");
type Browser = EventTarget & { sessionStorage: Storage };
const PREFIX = "tele:pending-booking:";
let moduleSequence = 0;

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  rejectWrites = false;

  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    if (this.rejectWrites)
      throw new DOMException("Storage quota", "QuotaExceededError");
    this.values.set(key, value);
  }
}

async function browserTest(
  run: (browser: Browser, store: MemoryStorage) => Promise<void>,
) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const store = new MemoryStorage();
  const browser = Object.assign(new EventTarget(), { sessionStorage: store });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: browser,
  });
  try {
    await run(browser, store);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

async function freshModule(): Promise<BookingRequests> {
  const url = new URL("../src/lib/bookingRequest.ts", import.meta.url);
  url.searchParams.set("booking-test", String(++moduleSequence));
  return (await import(url.href)) as BookingRequests;
}

function payload(
  overrides: Partial<AppointmentCreate> = {},
): AppointmentCreate {
  return {
    doctor_id: "a1000000-0000-4000-a000-000000000001",
    scheduled_at: "2035-11-01T10:00:00+07:00",
    reason: "Lý do khám minh họa",
    chat_session_id: "a2000000-0000-4000-a000-000000000001",
    twin_id: "a3000000-0000-4000-a000-000000000001",
    medical_record_id: "a4000000-0000-4000-a000-000000000001",
    context_ref: {
      case_ref: "case-demo-private",
      image_ref: "image-demo-private",
    },
    ...overrides,
  };
}

test("gửi đồng thời cùng nội dung giữ một key, chuẩn hóa giờ UTC/VN, UUID và lý do", async () => {
  await browserTest(async () => {
    const booking = await freshModule();
    const original = payload();
    const normalized = payload({
      doctor_id: original.doctor_id.toUpperCase(),
      scheduled_at: "2035-11-01T03:00:00Z",
      reason: `  ${original.reason}\n`,
      chat_session_id: original.chat_session_id!.toUpperCase(),
      twin_id: original.twin_id!.toUpperCase(),
      medical_record_id: original.medical_record_id!.toUpperCase(),
    });
    const keys = await Promise.all([
      booking.getBookingRequestKey("patient-a", original),
      booking.getBookingRequestKey("patient-a", normalized),
      booking.getBookingRequestKey(
        "patient-a",
        payload({ scheduled_at: "2035-11-01T10:00:00" }),
      ),
      booking.getBookingRequestKey("patient-a", original),
    ]);
    assert.equal(new Set(keys).size, 1);
    assert.match(keys[0], /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
  });
});

test("đổi ngày, bác sĩ, ca hoặc lý do tạo key riêng", async () => {
  await browserTest(async () => {
    const booking = await freshModule();
    const variants = [
      payload(),
      payload({ scheduled_at: "2035-11-02T10:00:00+07:00" }),
      payload({ doctor_id: "a1000000-0000-4000-a000-000000000002" }),
      payload({ reason: "Tái khám" }),
      payload({
        context_ref: { case_ref: "case-other", image_ref: "image-other" },
      }),
      payload({ medical_record_id: "a4000000-0000-4000-a000-000000000002" }),
    ];
    const keys = await Promise.all(
      variants.map((value) => booking.getBookingRequestKey("patient-a", value)),
    );
    assert.equal(new Set(keys).size, variants.length);
  });
});

test("key được cách ly theo tài khoản và clear chỉ tác động đúng tài khoản", async () => {
  await browserTest(async () => {
    const booking = await freshModule();
    const first = await booking.getBookingRequestKey("patient-a", payload());
    const second = await booking.getBookingRequestKey("patient-b", payload());
    assert.notEqual(first, second);
    booking.clearBookingRequests("patient-a");
    assert.notEqual(
      await booking.getBookingRequestKey("patient-a", payload()),
      first,
    );
    assert.equal(
      await booking.getBookingRequestKey("patient-b", payload()),
      second,
    );
    await assert.rejects(
      booking.getBookingRequestKey("", payload()),
      /đăng nhập lại/,
    );
  });
});

test("giữ key cho lần thử lại và chỉ hoàn tất đúng nội dung sau thành công", async () => {
  await browserTest(async () => {
    const booking = await freshModule();
    const first = await booking.getBookingRequestKey("patient-a", payload());
    const otherPayload = payload({ reason: "Nội dung khác" });
    const other = await booking.getBookingRequestKey("patient-a", otherPayload);
    assert.equal(
      await booking.getBookingRequestKey("patient-a", payload()),
      first,
    );
    await booking.completeBookingRequest("patient-a", payload());
    assert.notEqual(
      await booking.getBookingRequestKey("patient-a", payload()),
      first,
    );
    assert.equal(
      await booking.getBookingRequestKey("patient-a", otherPayload),
      other,
    );
  });
});

test("storage chỉ chứa fingerprint SHA-256 và key, không chứa lý do hay tham chiếu hồ sơ", async () => {
  await browserTest(async (_browser, store) => {
    const booking = await freshModule();
    await booking.getBookingRequestKey("patient-a", payload());
    const raw = store.getItem(PREFIX + "patient-a")!;
    const stored = JSON.parse(raw);
    assert.equal(stored.length, 1);
    assert.deepEqual(Object.keys(stored[0]).sort(), ["fingerprint", "key"]);
    assert.match(stored[0].fingerprint, /^[a-f0-9]{64}$/);
    for (const confidential of [
      payload().reason!,
      payload().medical_record_id!,
      payload().context_ref!.case_ref,
      payload().context_ref!.image_ref,
    ]) {
      assert.equal(raw.includes(confidential), false);
    }
  });
});

test("bỏ qua dữ liệu storage hỏng hoặc khóa không hợp lệ", async () => {
  await browserTest(async (_browser, store) => {
    store.setItem(
      PREFIX + "patient-a",
      JSON.stringify([
        null,
        { fingerprint: "invalid", key: crypto.randomUUID() },
        { fingerprint: "a".repeat(64), key: "invalid-key" },
      ]),
    );
    store.setItem(PREFIX + "patient-b", "not-json");
    const booking = await freshModule();
    for (const identity of ["patient-a", "patient-b"]) {
      const key = await booking.getBookingRequestKey(identity, payload());
      assert.match(key, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i);
      assert.equal(
        await booking.getBookingRequestKey(identity, payload()),
        key,
      );
    }
  });
});

test("tải lại module vẫn dùng key đang chờ từ sessionStorage", async () => {
  await browserTest(async () => {
    const firstModule = await freshModule();
    const first = await firstModule.getBookingRequestKey(
      "patient-a",
      payload(),
    );
    const afterReload = await freshModule();
    assert.equal(
      await afterReload.getBookingRequestKey("patient-a", payload()),
      first,
    );
  });
});

test("storage bị chặn hoặc đầy vẫn giữ key ổn định trong bộ nhớ", async () => {
  await browserTest(async (browser, store) => {
    store.setItem(
      PREFIX + "patient-quota",
      JSON.stringify([
        { fingerprint: "a".repeat(64), key: crypto.randomUUID() },
      ]),
    );
    store.rejectWrites = true;
    const booking = await freshModule();
    const quotaKey = await booking.getBookingRequestKey(
      "patient-quota",
      payload(),
    );
    assert.equal(
      await booking.getBookingRequestKey("patient-quota", payload()),
      quotaKey,
    );
    Object.defineProperty(browser, "sessionStorage", {
      configurable: true,
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
    const blockedKey = await booking.getBookingRequestKey(
      "patient-blocked",
      payload(),
    );
    assert.equal(
      await booking.getBookingRequestKey("patient-blocked", payload()),
      blockedKey,
    );
  });
});

test("đăng xuất dọn namespace đặt lịch, giữ nguyên các dữ liệu storage khác", async () => {
  await browserTest(async (browser, store) => {
    store.setItem("unrelated-setting", "keep-this-setting");
    store.setItem("dentai-ui-preference", "keep-this-too");
    const booking = await freshModule();
    const first = await booking.getBookingRequestKey("patient-a", payload());
    const second = await booking.getBookingRequestKey("patient-b", payload());
    browser.dispatchEvent(new Event("tele-session-revoked"));
    assert.equal(store.getItem(PREFIX + "patient-a"), null);
    assert.equal(store.getItem(PREFIX + "patient-b"), null);
    assert.equal(store.getItem("unrelated-setting"), "keep-this-setting");
    assert.equal(store.getItem("dentai-ui-preference"), "keep-this-too");
    assert.notEqual(
      await booking.getBookingRequestKey("patient-a", payload()),
      first,
    );
    assert.notEqual(
      await booking.getBookingRequestKey("patient-b", payload()),
      second,
    );
  });
});

test("clear hoặc đăng xuất khi đang digest không phục hồi key của phiên cũ", async () => {
  await browserTest(async (browser, store) => {
    const booking = await freshModule();
    for (const clear of [
      () => booking.clearBookingRequests("patient-a"),
      () => browser.dispatchEvent(new Event("tele-session-revoked")),
    ]) {
      let release!: () => void;
      let entered!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const reached = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      const spy = mock.method(
        crypto.subtle,
        "digest",
        async (...args: Parameters<SubtleCrypto["digest"]>) => {
          entered();
          await gate;
          return digest(...args);
        },
      );
      try {
        const pending = booking.getBookingRequestKey("patient-a", payload());
        await reached;
        clear();
        release();
        await assert.rejects(pending, /Phiên đặt lịch đã thay đổi/);
        assert.equal(store.getItem(PREFIX + "patient-a"), null);
      } finally {
        release();
        spy.mock.restore();
      }
    }
  });
});

test("callback hoàn tất cũ không xóa key mới sau khi phiên được dọn", async () => {
  await browserTest(async () => {
    const booking = await freshModule();
    await booking.getBookingRequestKey("patient-a", payload());
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const spy = mock.method(
      crypto.subtle,
      "digest",
      async (...args: Parameters<SubtleCrypto["digest"]>) => {
        entered();
        await gate;
        return digest(...args);
      },
    );
    try {
      const oldCompletion = booking.completeBookingRequest(
        "patient-a",
        payload(),
      );
      await reached;
      spy.mock.restore();
      booking.clearBookingRequests("patient-a");
      const current = await booking.getBookingRequestKey(
        "patient-a",
        payload(),
      );
      release();
      await oldCompletion;
      assert.equal(
        await booking.getBookingRequestKey("patient-a", payload()),
        current,
      );
    } finally {
      release();
      spy.mock.restore();
    }
  });
});
