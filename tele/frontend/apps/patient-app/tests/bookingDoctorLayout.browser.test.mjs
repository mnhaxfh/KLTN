import assert from "node:assert/strict";
import test from "node:test";
import { pathToFileURL } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const base = process.env.PATIENT_URL || "http://127.0.0.1:3182";
const targetDate = "2035-11-12";
const doctors = Array.from({ length: 10 }, (_, index) => ({
  doctor_id: `synthetic-doctor-${index}`,
  full_name: index === 0 ? "Nguyễn Thị Bác Sĩ Kiểm Thử Tên Dài" : `Bác Sĩ Kiểm Thử ${index}`,
  specialty: index === 0 ? "Chuyên khoa kiểm thử" : index === 1 ? "General Medicine" : null,
  available_slot_count: index === 1 ? 0 : 20,
  can_book: index !== 1,
}));

async function fixture({ width = 1280, height = 1000, entries = doctors, dayEntries = entries, directoryError = false, unavailableSlots = false, chooseDate = true, advanceClock = false, loseFirstBookingResponse = false } = {}) {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  const errors = [];
  const requests = [];
  const bookings = [];
  page.on("pageerror", error => errors.push(error.message));
  const now = new Date("2035-11-10T02:00:00Z");
  if (advanceClock) await page.clock.install({ time: now });
  else await page.clock.setFixedTime(now);
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "synthetic-token");
    localStorage.setItem("user", JSON.stringify({ id: "synthetic-patient", role: "patient", full_name: "Bệnh nhân kiểm thử" }));
  });
  let revokedSlot = false;
  let slotsUnavailable = false;
  let directoryUnavailable = directoryError;
  let doctorDatesUnavailable = false;
  const heldCalendars = new Map();
  let finishBookingRetry;
  const heldBookingRetry = new Promise(resolve => { finishBookingRetry = resolve; });
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1/, "");
    if (path === "/appointments" && route.request().method() === "POST") {
      const payload = route.request().postDataJSON();
      bookings.push({ payload, key: route.request().headers()["idempotency-key"] });
      if (loseFirstBookingResponse) {
        if (bookings.length === 1) return route.abort("failed");
        await heldBookingRetry;
      }
      return route.fulfill({ status: 201, json: { ...payload, id: "synthetic-appointment", status: "confirmed", doctor_name: "Bác sĩ kiểm thử", patient_id: "synthetic-patient" } });
    }
    if (path === "/schedule/booking/dates") {
      return route.fulfill({ json: [{ date: targetDate, has_available_slot: true }, { date: "2035-11-13", has_available_slot: true }] });
    }
    if (path === "/schedule/booking/doctor-directory") {
      if (directoryUnavailable) return route.fulfill({ status: 503, json: { detail: "Synthetic failure" } });
      return route.fulfill({ json: entries.map(({ doctor_id, full_name, specialty }) => ({ doctor_id, full_name, specialty })) });
    }
    if (path === "/schedule/booking/doctor-dates") {
      const id = url.searchParams.get("doctor_id");
      const delayed = heldCalendars.get(id);
      if (delayed) {
        heldCalendars.delete(id);
        await delayed.ready;
      }
      if (doctorDatesUnavailable) return route.fulfill({ status: 503, json: { detail: "Synthetic failure" } });
      const dates = url.searchParams.get("from_date") === "2035-12-01"
        ? [{ date: "2035-12-04", has_available_slot: true }]
        : id === doctors[1].doctor_id
          ? [{ date: targetDate, has_available_slot: false }]
          : [{ date: targetDate, has_available_slot: true }, { date: "2035-11-13", has_available_slot: true }];
      if (id === doctors[0].doctor_id && url.searchParams.get("from_date") === "2035-11-01") {
        dates.push({ date: "2035-11-14", has_available_slot: false });
      }
      try {
        await route.fulfill({ json: dates });
      } finally {
        delayed?.complete();
      }
      return;
    }
    if (path === "/schedule/booking/doctors") {
      return route.fulfill({ json: dayEntries });
    }
    if (path === "/schedule/booking/slots") {
      const doctorId = url.searchParams.get("doctor_id");
      const day = url.searchParams.get("target_date") ?? targetDate;
      requests.push(doctorId);
      if (slotsUnavailable) return route.fulfill({ status: 503, json: { detail: "Synthetic failure" } });
      return route.fulfill({ json: {
        doctor_id: doctorId, target_date: day,
        server_time: "2035-11-10T02:00:00Z", earliest_booking_at: "2035-11-10T02:05:00Z",
        slots: Array.from({ length: 20 }, (_, index) => {
          const blocked = (unavailableSlots && index === 19) || (revokedSlot && index === 0);
          return {
            start_time: `${day}T${String(7 + Math.floor(index / 2)).padStart(2, "0")}:${index % 2 ? "30" : "00"}:00+07:00`,
            end_time: `${day}T${String(7 + Math.floor((index + 1) / 2)).padStart(2, "0")}:${index % 2 ? "00" : "30"}:00+07:00`,
            status: blocked ? "BLOCKED" : "AVAILABLE",
            can_book: !blocked, unavailable_reason: blocked ? "blocked" : null,
          };
        }),
      } });
    }
    return route.fulfill({ json: path === "/medical-records" || path === "/appointments" ? [] : { items: [], unread_count: 0 } });
  });
  await page.goto(base + "/book");
  if (chooseDate) await page.locator('[aria-label="12/11/2035, có giờ trống"]').click();
  return {
    browser, page, requests, bookings, errors,
    revokeSlot() { revokedSlot = true; },
    setSlotsUnavailable(value) { slotsUnavailable = value; },
    setDirectoryUnavailable(value) { directoryUnavailable = value; },
    setDoctorDatesUnavailable(value) { doctorDatesUnavailable = value; },
    holdDoctorDates(id) {
      let resume;
      let complete;
      const ready = new Promise(resolve => { resume = resolve; });
      const finished = new Promise(resolve => { complete = resolve; });
      heldCalendars.set(id, { ready, complete });
      return { resume, finished };
    },
    finishBookingRetry,
  };
}

function doctorPicker(page) {
  return page.getByRole("textbox", { name: "Chọn bác sĩ", exact: true }).and(page.locator("input:enabled"));
}

async function chooseDoctor(page, doctor = doctors[0]) {
  await page.locator(".booking-doctor-picker").click();
  await page.locator("#booking-doctor-options").getByRole("option", { name: `BS. ${doctor.full_name}`, exact: true }).click();
}

function day(page, label) {
  return page.locator(`[aria-label="${label}"]`);
}

test("Booking keeps selections across mobile, tablet and desktop and places the doctor above times", async () => {
  const f = await fixture();
  const { page } = f;
  try {
    await chooseDoctor(page);
    const slot = page.getByRole("button", { name: "07:00, còn trống", exact: true });
    await slot.click();
    const reason = page.getByRole("textbox", { name: "Lý do khám", exact: true });
    await reason.fill("Tư vấn triệu chứng kiểm thử");

    for (const [width, height] of [[375, 812], [768, 768], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      const mobile = width < 768;
      await page.locator(mobile ? ".booking-confirm-footer" : ".booking-summary").waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `page overflow at ${width}`);
      assert.equal(await reason.inputValue(), "Tư vấn triệu chứng kiểm thử");
      assert.equal(await slot.getAttribute("aria-pressed"), "true");
      assert.match(await page.locator(".booking-doctor-picker").innerText(), /Nguyễn Thị/);
      const calendar = await page.locator(".booking-calendar-panel").boundingBox();
      const doctor = await page.locator(".booking-doctor-panel").boundingBox();
      const time = await page.locator(".booking-time-panel").boundingBox();
      assert.ok(doctor.y + doctor.height <= time.y);
      if (width === 1280) {
        assert.ok(calendar.x + calendar.width <= doctor.x);
        assert.equal(doctor.x, time.x);
      }
      if (mobile) assert.ok(doctor.y < calendar.y && calendar.y < time.y);
    }
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Searching and selecting by keyboard can start a booking before choosing a date", async () => {
  const f = await fixture({ width: 375, chooseDate: false });
  const { page } = f;
  try {
    await doctorPicker(page).focus();
    await doctorPicker(page).press("Space");
    const search = page.getByRole("textbox", { name: "Tìm tên bác sĩ" });
    await search.fill("không khớp tên");
    await page.getByText("Không tìm thấy bác sĩ.").waitFor();
    await search.fill("Nguyễn");
    await page.getByRole("option", { name: /Nguyễn/ }).waitFor();
    await search.press("ArrowDown");
    await page.keyboard.press("Enter");
    const fullDay = day(page, "14/11/2035, có lịch làm việc, hết giờ trống");
    await fullDay.waitFor();
    assert.equal(await fullDay.locator("..").evaluate(el => el.classList.contains("p-disabled")), true);
    assert.equal(await day(page, "15/11/2035, không có giờ trống").locator(".booking-day-dot").count(), 0);
    assert.deepEqual(f.requests, []);
    await day(page, "13/11/2035, có giờ trống").click();
    await page.getByRole("button", { name: "07:30, còn trống", exact: true }).click();
    await page.getByRole("textbox", { name: "Lý do khám", exact: true }).fill("Đặt theo bác sĩ");
    await page.getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
    await page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" }).getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
    await page.getByRole("heading", { name: "Đặt lịch thành công!" }).waitFor();
    assert.deepEqual(f.bookings[0].payload, {
      doctor_id: doctors[0].doctor_id, scheduled_at: "2035-11-13T07:30:00+07:00", reason: "Đặt theo bác sĩ",
    });
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Selecting a date limits the dropdown to doctors on duty and hides specialties", async () => {
  const [available, full, offDuty] = doctors;
  const f = await fixture({ chooseDate: false, entries: [available, full, offDuty], dayEntries: [full, available] });
  const { page } = f;
  const list = page.locator("#booking-doctor-options");
  try {
    await page.locator(".booking-doctor-picker").click();
    await list.getByRole("option", { name: `BS. ${offDuty.full_name}`, exact: true }).waitFor();
    assert.equal(await list.getByText("Chuyên khoa kiểm thử", { exact: true }).count(), 0);
    assert.equal(await list.getByText("General Medicine", { exact: true }).count(), 0);
    await page.keyboard.press("Escape");
    await day(page, "12/11/2035, có giờ trống").click();
    await page.locator(".booking-doctor-picker").click();
    await list.getByText("Còn 20 khung giờ", { exact: true }).waitFor();
    assert.deepEqual(await list.getByRole("option").evaluateAll(options => options.map(option => option.getAttribute("aria-label"))),
      [`BS. ${available.full_name}`, `BS. ${full.full_name}`]);
    assert.equal(await list.getByText("Hết giờ trong ngày đã chọn", { exact: true }).count(), 1);
    assert.equal(await list.getByText("Chuyên khoa kiểm thử", { exact: true }).count(), 0);
    assert.equal(await list.getByText("General Medicine", { exact: true }).count(), 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("An empty daily doctor list does not fall back to the directory", async () => {
  const f = await fixture({ dayEntries: [] });
  try {
    await f.page.getByText("Không có bác sĩ làm việc vào ngày đã chọn.", { exact: true }).waitFor();
    assert.equal(await f.page.locator("#booking-doctor").isDisabled(), true);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Choosing a full doctor clears the incompatible date and keeps the doctor when browsing months", async () => {
  const f = await fixture();
  const { page } = f;
  try {
    await page.locator(".booking-doctor-picker").click();
    const options = page.getByRole("option");
    const labels = await options.evaluateAll(items => items.map(item => item.getAttribute("aria-label")));
    assert.ok(labels.indexOf(`BS. ${doctors[0].full_name}`) < labels.indexOf(`BS. ${doctors[1].full_name}`));
    await options.filter({ hasText: "Hết giờ trong ngày đã chọn" }).click();
    await day(page, "12/11/2035, có lịch làm việc, hết giờ trống").waitFor();
    await page.getByText("Tháng này không còn giờ trống. Hãy xem tháng tiếp theo.").waitFor();
    assert.deepEqual(f.requests, []);
    await page.locator(".p-datepicker-next").click();
    await day(page, "4/12/2035, có giờ trống").click();
    await page.getByRole("button", { name: "07:00, còn trống", exact: true }).waitFor();
    assert.deepEqual(f.requests, [doctors[1].doctor_id]);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("A late calendar response cannot replace the currently selected doctor's dates", async () => {
  const f = await fixture({ chooseDate: false });
  const { page } = f;
  const delayed = f.holdDoctorDates(doctors[0].doctor_id);
  try {
    await Promise.all([
      page.waitForRequest(request => new URL(request.url()).searchParams.get("doctor_id") === doctors[0].doctor_id),
      chooseDoctor(page),
    ]);
    await chooseDoctor(page, doctors[1]);
    await day(page, "12/11/2035, có lịch làm việc, hết giờ trống").waitFor();
    delayed.resume();
    await delayed.finished;
    assert.equal(await day(page, "14/11/2035, có lịch làm việc, hết giờ trống").count(), 0);
    assert.equal(await day(page, "12/11/2035, có giờ trống").count(), 0);
    assert.deepEqual(f.requests, []);
    assert.deepEqual(f.errors, []);
  } finally { delayed.resume(); await f.browser.close(); }
});

test("The doctor directory and calendar can retry after a failed read", async () => {
  const f = await fixture({ chooseDate: false, directoryError: true });
  const { page } = f;
  try {
    const directoryRetry = page.getByRole("button", { name: "Thử lại danh sách bác sĩ" });
    await directoryRetry.waitFor();
    f.setDirectoryUnavailable(false);
    await directoryRetry.click();
    f.setDoctorDatesUnavailable(true);
    await chooseDoctor(page);
    const retry = page.getByRole("button", { name: "Thử lại lịch khám" });
    await retry.waitFor();
    assert.equal(await day(page, "12/11/2035, có giờ trống").count(), 0);
    f.setDoctorDatesUnavailable(false);
    await retry.click();
    await day(page, "12/11/2035, có giờ trống").waitFor();
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Review precedes the real booking request, preserves the payload and restores focus on cancel", async () => {
  const f = await fixture({ entries: doctors.slice(0, 1) });
  try {
    await chooseDoctor(f.page);
    const summary = f.page.getByRole("complementary", { name: "Tóm tắt lịch khám", exact: true });
    await summary.getByRole("heading", { name: "Tóm tắt lịch khám", exact: true }).waitFor();
    assert.equal(await summary.getByText("Tư vấn qua cuộc gọi video", { exact: true }).count(), 0);
    const note = summary.getByText(/^Bạn có thể vào phòng từ 10 phút trước giờ hẹn\./);
    await note.waitFor();
    const confirm = summary.getByRole("button", { name: "Xác nhận đặt lịch", exact: true });
    assert.equal(await confirm.getAttribute("aria-describedby"), await note.getAttribute("id"));
    assert.equal(await confirm.isEnabled(), true);
    await f.page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    await f.page.getByRole("textbox", { name: "Lý do khám", exact: true }).fill("Tư vấn kiểm thử");
    await confirm.click();
    const dialog = f.page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" });
    await dialog.waitFor();
    assert.equal(f.bookings.length, 0);
    await f.page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await confirm.evaluate(el => el === document.activeElement), true);
    await confirm.click();
    await dialog.getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
    await f.page.getByRole("heading", { name: "Đặt lịch thành công!", exact: true }).waitFor();
    assert.equal(f.bookings.length, 1);
    assert.deepEqual(f.bookings[0].payload, { doctor_id: doctors[0].doctor_id, scheduled_at: "2035-11-12T07:00:00+07:00", reason: "Tư vấn kiểm thử" });
    assert.ok(f.bookings[0].key);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

for (const mobile of [false, true]) {
  test(`Booking recovery is available after a lost response on ${mobile ? "mobile" : "desktop"}`, async () => {
    const f = await fixture({ width: mobile ? 375 : 1280, height: mobile ? 812 : 720, loseFirstBookingResponse: true });
    const { page } = f;
    try {
      await chooseDoctor(page);
      await page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
      const reason = page.getByRole("textbox", { name: "Lý do khám", exact: true });
      await reason.fill("Tư vấn kiểm thử mất phản hồi");
      const confirm = page.getByRole("button", { name: "Xác nhận đặt lịch", exact: true });
      await confirm.click();
      const dialog = page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" });
      await dialog.getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
      await dialog.getByText(/Lịch có thể đã được lưu/).waitFor();
      const retry = dialog.getByRole("button", { name: "Thử lại xác nhận", exact: true });
      const check = dialog.getByRole("button", { name: "Kiểm tra Lịch khám", exact: true });
      assert.equal(await retry.isEnabled(), true);
      assert.equal(await check.isEnabled(), true);
      assert.equal(await dialog.getByText("Không đặt được lịch. Vui lòng thử lại.", { exact: true }).count(), 0);
      assert.equal(await reason.isDisabled(), true);
      assert.equal(f.bookings.length, 1);
      assert.ok(f.bookings[0].key);

      if (mobile) {
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        const status = page.locator(".booking-form-status");
        await status.getByText(/Lịch có thể đã được lưu/).waitFor();
        assert.equal(await status.getByRole("button", { name: "Thử lại xác nhận", exact: true }).isEnabled(), true);
        await confirm.click();
        await check.click();
        await page.waitForURL("**/appointments");
        assert.equal(f.bookings.length, 1);
      } else {
        await Promise.all([
          page.waitForRequest(request => request.method() === "POST" && new URL(request.url()).pathname.endsWith("/appointments")),
          retry.click(),
        ]);
        const disabledButton = page.locator("button:disabled");
        await Promise.all([
          retry.and(disabledButton).waitFor(),
          check.and(disabledButton).waitFor(),
        ]);
        f.finishBookingRetry();
        await page.getByRole("heading", { name: "Đặt lịch thành công!", exact: true }).waitFor();
        assert.equal(f.bookings.length, 2);
        assert.deepEqual(f.bookings[1], f.bookings[0]);
      }
      assert.deepEqual(f.errors, []);
    } finally {
      f.finishBookingRetry();
      await f.browser.close();
    }
  });
}

test("Changing the date keeps the doctor and clearing the filter keeps the date", async () => {
  const f = await fixture({ unavailableSlots: true });
  try {
    await chooseDoctor(f.page);
    await f.page.getByRole("button", { name: /Hiện khung giờ không khả dụng/ }).click();
    const blocked = f.page.getByRole("button", { name: "16:30, Không nhận lịch", exact: true });
    assert.equal(await blocked.isDisabled(), true);
    await f.page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    await f.page.getByRole("textbox", { name: "Lý do khám", exact: true }).fill("Giữ nội dung đã nhập");
    await f.page.getByRole("button", { name: "Đổi ngày khám", exact: true }).click();
    await f.page.locator('[aria-label="13/11/2035, có giờ trống"]').click();
    await f.page.getByRole("button", { name: "07:00, còn trống", exact: true }).waitFor();
    assert.match(await f.page.locator(".booking-doctor-picker").innerText(), /Nguyễn Thị/);
    assert.equal(await f.page.locator('.booking-slot-button[aria-pressed="true"]').count(), 0);
    await f.page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    await f.page.getByRole("button", { name: "Bỏ chọn bác sĩ", exact: true }).click();
    await f.page.getByText("Chọn bác sĩ để xem giờ trống.", { exact: true }).waitFor();
    assert.equal(await day(f.page, "13/11/2035, có giờ trống").locator("..").evaluate(el => el.classList.contains("p-highlight")), true);
    assert.equal(await f.page.locator('.booking-slot-button[aria-pressed="true"]').count(), 0);
    await chooseDoctor(f.page, doctors[2]);
    await f.page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    assert.equal(await f.page.getByRole("textbox", { name: "Lý do khám", exact: true }).inputValue(), "Giữ nội dung đã nhập");
    assert.equal(f.bookings.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

async function expectStepFocus(page, step, message) {
  await page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" }).waitFor({ state: "hidden" });
  await page.getByText(message, { exact: true }).waitFor();
  await page.waitForFunction((target) => target === 3
    ? document.activeElement?.id === "booking-reason"
    : document.activeElement?.getAttribute("data-booking-heading") === String(target), step);
}

test("Desktop confirmation guides each missing item in page order without sending a booking", async () => {
  const f = await fixture({ chooseDate: false, height: 720 });
  const { page } = f;
  try {
    const confirm = page.getByRole("button", { name: "Xác nhận đặt lịch", exact: true });
    await confirm.click();
    await expectStepFocus(page, 3, "Vui lòng nhập lý do khám.");
    await page.getByRole("textbox", { name: "Lý do khám", exact: true }).fill("Kiểm thử trên desktop");
    await confirm.click();
    await expectStepFocus(page, 0, "Vui lòng chọn ngày khám.");
    await page.locator('[aria-label="12/11/2035, có giờ trống"]').click();
    await confirm.click();
    await expectStepFocus(page, 1, "Vui lòng chọn bác sĩ.");
    await chooseDoctor(page);
    await page.getByRole("button", { name: "07:00, còn trống", exact: true }).waitFor();
    await confirm.click();
    await expectStepFocus(page, 2, "Vui lòng chọn giờ khám.");
    await page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    await confirm.click();
    await page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" }).waitFor();
    assert.equal(f.bookings.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Mobile confirmation follows visual order, including when it starts inside the summary", async () => {
  const f = await fixture({ chooseDate: false, width: 375, height: 812 });
  const { page } = f;
  try {
    const confirm = page.locator(".booking-confirm-footer").getByRole("button", { name: "Xác nhận đặt lịch", exact: true });
    await page.getByRole("button", { name: "Xem tóm tắt lịch hẹn", exact: true }).click();
    const summary = page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" });
    await summary.getByRole("heading", { name: "Tóm tắt lịch khám", exact: true }).waitFor();
    await summary.getByText(/^Bạn có thể vào phòng từ 10 phút trước giờ hẹn\./).waitFor();
    await summary.getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
    await expectStepFocus(page, 3, "Vui lòng nhập lý do khám.");
    await page.getByRole("textbox", { name: "Lý do khám", exact: true }).fill("Kiểm thử trên mobile");
    await confirm.click();
    await expectStepFocus(page, 1, "Vui lòng chọn bác sĩ.");
    await chooseDoctor(page);
    await confirm.click();
    await expectStepFocus(page, 0, "Vui lòng chọn ngày khám.");
    await page.locator('[aria-label="12/11/2035, có giờ trống"]').click();
    await page.getByRole("button", { name: "07:00, còn trống", exact: true }).waitFor();
    await confirm.click();
    await expectStepFocus(page, 2, "Vui lòng chọn giờ khám.");
    await page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    await confirm.click();
    await page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" }).waitFor();
    assert.equal(f.bookings.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("A refreshed slot becoming unavailable preserves the desktop reason until confirmation", async () => {
  const f = await fixture({ advanceClock: true });
  const { page } = f;
  try {
    await chooseDoctor(page);
    await page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    const reason = page.getByRole("textbox", { name: "Lý do khám", exact: true });
    await reason.fill("Tư vấn kiểm thử");
    f.revokeSlot();
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/schedule/booking/slots")),
      page.clock.fastForward(30_001),
    ]);
    const staleSlotMessage = "Khung giờ đã chọn không còn có thể đặt. Vui lòng chọn một giờ khác.";
    await page.getByText(staleSlotMessage, { exact: true }).waitFor();
    assert.equal(await reason.evaluate(el => el === document.activeElement), true);
    await page.keyboard.type(" tiếp tục");
    assert.equal(await reason.inputValue(), "Tư vấn kiểm thử tiếp tục");
    assert.equal(await page.getByText(staleSlotMessage, { exact: true }).isVisible(), true);

    await page.getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
    await expectStepFocus(page, 2, staleSlotMessage);
    assert.equal(f.bookings.length, 0);
    await page.getByRole("button", { name: "07:30, còn trống", exact: true }).click();
    assert.equal(await reason.inputValue(), "Tư vấn kiểm thử tiếp tục");
    assert.equal(await page.getByText(staleSlotMessage, { exact: true }).count(), 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Review closes and returns focus to time when a refreshed slot becomes unavailable", async () => {
  const f = await fixture({ advanceClock: true });
  const { page } = f;
  try {
    await chooseDoctor(page);
    await page.getByRole("button", { name: "07:00, còn trống", exact: true }).click();
    await page.getByRole("textbox", { name: "Lý do khám", exact: true }).fill("Kiểm thử cập nhật giờ");
    await page.getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
    await page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" }).waitFor();
    f.revokeSlot();
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/schedule/booking/slots")),
      page.clock.fastForward(30_001),
    ]);
    await expectStepFocus(page, 2, "Khung giờ đã chọn không còn có thể đặt. Vui lòng chọn một giờ khác.");
    await page.getByRole("button", { name: /Hiện khung giờ không khả dụng/ }).click();
    assert.equal(await page.getByRole("button", { name: "07:00, Không nhận lịch", exact: true }).isDisabled(), true);
    assert.equal(f.bookings.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Calendar keeps one date tab stop while the availability clock ticks", async () => {
  const f = await fixture({ advanceClock: true });
  const { page } = f;
  try {
    const calendar = page.locator(".p-datepicker-calendar");
    const firstDay = calendar.locator("td", { has: page.locator('[aria-label="12/11/2035, có giờ trống"]') });
    const nextDay = calendar.locator("td", { has: page.locator('[aria-label="13/11/2035, có giờ trống"]') });
    await firstDay.locator("[tabindex]").focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await nextDay.evaluate(day => day.contains(document.activeElement)), true);

    await page.clock.runFor(2_500);
    assert.equal(await nextDay.evaluate(day => day.contains(document.activeElement)), true);
    assert.equal(await nextDay.locator('[tabindex="0"]').count(), 1);
    assert.equal(await calendar.locator('[tabindex="0"]').count(), 1);
    await page.keyboard.press("Tab");
    assert.equal(await calendar.evaluate(grid => grid.contains(document.activeElement)), false);
    await page.keyboard.press("Shift+Tab");
    assert.equal(await nextDay.evaluate(day => day.contains(document.activeElement)), true);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Selecting the same doctor keeps the chosen time with keyboard and mouse", async () => {
  const f = await fixture();
  const { page } = f;
  try {
    await chooseDoctor(page);
    const slot = page.getByRole("button", { name: "07:00, còn trống", exact: true });
    await slot.click();
    await page.getByRole("textbox", { name: "Lý do khám", exact: true }).fill("Giữ giờ đã chọn");
    await doctorPicker(page).press("Space");
    await page.locator("#booking-doctor-options").getByRole("option", { name: `BS. ${doctors[0].full_name}` }).press("Enter");
    assert.equal(await slot.getAttribute("aria-pressed"), "true");

    await chooseDoctor(page);
    assert.equal(await slot.getAttribute("aria-pressed"), "true");
    await page.getByRole("button", { name: "Xác nhận đặt lịch", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" });
    await dialog.getByText(/07:00/).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    await chooseDoctor(page, doctors[2]);
    await slot.waitFor();
    assert.equal(await slot.getAttribute("aria-pressed"), "false");
    assert.equal(f.bookings.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test("Refreshing failed slots clears a resolved confirmation error and shows a newly revoked time", async () => {
  const f = await fixture();
  const { page } = f;
  try {
    await chooseDoctor(page);
    const slot = page.getByRole("button", { name: "07:00, còn trống", exact: true });
    await slot.click();
    const reason = page.getByRole("textbox", { name: "Lý do khám", exact: true });
    await reason.fill("Giữ lý do sau khi tải lại");
    const confirm = page.getByRole("button", { name: "Xác nhận đặt lịch", exact: true });
    const retry = page.getByRole("button", { name: "Thử lại khung giờ", exact: true });
    const oldMessage = "Vui lòng thử tải lại khung giờ.";
    const revokedMessage = "Khung giờ đã chọn không còn có thể đặt. Vui lòng chọn một giờ khác.";

    for (const revoked of [false, true]) {
      f.setSlotsUnavailable(true);
      await page.getByRole("button", { name: "Cập nhật lịch trống", exact: true }).click();
      await retry.waitFor();
      await confirm.click();
      await expectStepFocus(page, 2, oldMessage);

      f.setSlotsUnavailable(false);
      if (revoked) f.revokeSlot();
      await retry.click();
      await retry.waitFor({ state: "hidden" });
      assert.equal(await page.getByText(oldMessage, { exact: true }).count(), 0);
      if (revoked) {
        await page.getByText(revokedMessage, { exact: true }).waitFor();
        await page.getByRole("button", { name: /Hiện khung giờ không khả dụng/ }).click();
        assert.equal(await page.getByRole("button", { name: "07:00, Không nhận lịch", exact: true }).isDisabled(), true);
      } else {
        assert.equal(await slot.getAttribute("aria-pressed"), "true");
        await confirm.click();
        const dialog = page.getByRole("dialog", { name: "Tóm tắt lịch hẹn" });
        await dialog.getByText(/Giữ lý do sau khi tải lại/).waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }
    }
    assert.equal(f.bookings.length, 0);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
