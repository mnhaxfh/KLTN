import assert from "node:assert/strict";
import test from "node:test";
import { parseCsv, generateSampleCsvContent, applyCsvToSchedule, countConflictingDoctors } from "../src/lib/scheduleCsv.ts";

const doctors = [{ doctor_id: "doctor-a", full_name: "Nguyễn Văn A" }];
const parse = (rows: string, year = 2027, monthIndex = 3) => parseCsv(`ngay,ten_bac_si\r\n${rows}`, doctors, year, monthIndex);

test("matches case and repeated spaces, de-duplicates doctor/day pairs", () => {
  const result = parse("15/04/2027,  NGUYỄN   VĂN A\n15/04/2027,Nguyễn Văn A");
  assert.deepEqual(result.matched, [{ doctorId: "doctor-a", day: 15 }]);
  assert.equal(result.unmatched.length, 0);
});

test("invalid calendar dates do not discard valid rows", () => {
  const result = parse("31/04/2027,Nguyễn Văn A\n15/04/2027,Nguyễn Văn A\n00/04/2027,Nguyễn Văn A");
  assert.deepEqual(result.matched, [{ doctorId: "doctor-a", day: 15 }]);
  assert.equal(result.unmatched.length, 2);
  assert.match(result.unmatched[0].reason, /không tồn tại/);
});

test("leap days are validated for their actual year", () => {
  assert.equal(parse("29/02/2028,Nguyễn Văn A", 2028, 1).matched.length, 1);
  assert.equal(parse("29/02/2027,Nguyễn Văn A", 2027, 1).unmatched.length, 1);
});

test("rejects partially numeric dates and impossible months", () => {
  const result = parse("15oops/04/2027,Nguyễn Văn A\n15/13/2027,Nguyễn Văn A\n15/04/2027oops,Nguyễn Văn A");
  assert.equal(result.matched.length, 0);
  assert.equal(result.unmatched.length, 3);
});

test("counts valid dates outside the selected month separately", () => {
  const result = parse("15/05/2027,Nguyễn Văn A\n15/04/2028,Nguyễn Văn A");
  assert.equal(result.outOfMonth, 2);
  assert.equal(result.unmatched.length, 0);
});

test("reads quoted fields, escaped quotes, BOM and CRLF", () => {
  const doc = { doctor_id: "quoted", full_name: 'Nguyễn, Văn "A"' };
  const text = '\uFEFF"ngay","ten_bac_si"\r\n"15/04/2027","Nguyễn, Văn ""A"""\r\n';
  assert.deepEqual(parseCsv(text, [doc], 2027, 3).matched, [{ doctorId: "quoted", day: 15 }]);
});

test("reads multiline fields and reports physical line numbers", () => {
  const result = parse('15/04/2027,"Nguyễn\nVăn A"\n31/04/2027,Nguyễn Văn A');
  assert.deepEqual(result.matched, [{ doctorId: "doctor-a", day: 15 }]);
  assert.equal(result.unmatched[0].row, 4);
});

test("ambiguous names never silently select a doctor", () => {
  const result = parseCsv("ngay,ten_bac_si\n15/04/2027,Nguyễn Văn A", [
    ...doctors, { doctor_id: "doctor-b", full_name: "  NGUYỄN VĂN A " },
  ], 2027, 3);
  assert.deepEqual(result.matched, []);
  assert.match(result.unmatched[0].reason, /Tên trùng/);
});

test("reports unknown names and incomplete rows", () => {
  const result = parse("15/04/2027,Không tồn tại\n16/04/2027\n17/04/2027,");
  assert.equal(result.matched.length, 0);
  assert.equal(result.unmatched.length, 3);
});

test("rejects missing headers and malformed CSV", () => {
  assert.throws(() => parseCsv("15/04/2027,Nguyễn Văn A", doctors, 2027, 3), /tiêu đề/);
  assert.throws(() => parse('15/04/2027,"Nguyễn Văn A'), /chưa đóng/);
  assert.throws(() => parse('15/04/2027,"Nguyễn Văn A"extra'), /không hợp lệ/);
  assert.throws(() => parseCsv("\n\n", doctors, 2027, 3), /không có dữ liệu/);
});

test("downloaded sample round-trips doctor names with commas and quotes", () => {
  const docs = [{ doctor_id: "a", full_name: 'Nguyễn, Văn "A"' }, { doctor_id: "b", full_name: "Trần Thị B" }];
  const result = parseCsv(generateSampleCsvContent(docs, 2027, 4), docs, 2027, 3);
  assert.deepEqual(result.matched, [{ doctorId: "a", day: 2 }, { doctorId: "b", day: 5 }]);
  assert.deepEqual(result.unmatched, []);
});

test("merge/overwrite affect only matched doctors and preserve the input", () => {
  const current = { "doctor-a": [2, 15], "doctor-b": [9] };
  const matched = [{ doctorId: "doctor-a", day: 15 }, { doctorId: "doctor-a", day: 20 }];
  assert.equal(countConflictingDoctors(matched, current), 1);
  assert.deepEqual(applyCsvToSchedule(current, "merge", matched), { "doctor-a": [2, 15, 20], "doctor-b": [9] });
  assert.deepEqual(applyCsvToSchedule(current, "overwrite", matched), { "doctor-a": [15, 20], "doctor-b": [9] });
  assert.deepEqual(current, { "doctor-a": [2, 15], "doctor-b": [9] });
});

const sameNameDoctors = [
  { doctor_id: "a", full_name: "Nguyễn Văn A", email: "bs.a@example.test" },
  { doctor_id: "b", full_name: "Nguyễn Văn A", email: "bs.b@example.test" },
];

test("email disambiguates names, accepts reordered columns and ignores email case", () => {
  const result = parseCsv("email,ngay,ten_bac_si\n BS.B@EXAMPLE.TEST ,15/04/2027,Nguyễn Văn A", sameNameDoctors, 2027, 3);
  assert.deepEqual(result.matched, [{ doctorId: "b", day: 15 }]);
  assert.deepEqual(result.unmatched, []);
});

test("email-only files do not require names or doctor IDs", () => {
  const result = parseCsv("ngay,email\n15/04/2027,bs.a@example.test\n15/04/2027,BS.A@example.test", sameNameDoctors, 2027, 3);
  assert.deepEqual(result.matched, [{ doctorId: "a", day: 15 }]);
});

test("Tên duy nhất được ưu tiên, không phụ thuộc email điền kèm", () => {
  const result = parseCsv("ngay,ten_bac_si,email\n15/04/2027,Nguyễn Văn A,unknown@example.test\n16/04/2027,Nguyễn Văn A,broken email",
    [sameNameDoctors[0]], 2027, 3);
  assert.deepEqual(result.matched, [{ doctorId: "a", day: 15 }, { doctorId: "a", day: 16 }]);
  assert.deepEqual(result.unmatched, []);
});

test("Không dùng email để bỏ qua tên không tìm thấy", () => {
  const docs = [sameNameDoctors[0], { doctor_id: "b", full_name: "Trần Thị B", email: "bs.b@example.test" }];
  const result = parseCsv("ngay,ten_bac_si,email\n15/04/2027,Tên viết tắt,bs.b@example.test\n16/04/2027,Nguyễn Văn A,", docs, 2027, 3);
  assert.deepEqual(result.matched, [{ doctorId: "a", day: 16 }]);
  assert.match(result.unmatched[0].reason, /Không tìm thấy.*tên/);
});

test("Tên duy nhất không bị chuyển sang bác sĩ khác theo email", () => {
  const docs = [sameNameDoctors[0], { doctor_id: "b", full_name: "Trần Thị B", email: "bs.b@example.test" }];
  const result = parseCsv("ngay,ten_bac_si,email\n15/04/2027,Nguyễn Văn A,bs.b@example.test", docs, 2027, 3);
  assert.deepEqual(result.matched, [{ doctorId: "a", day: 15 }]);
});

test("Tên trùng phải có email hợp lệ và thuộc đúng nhóm tên", () => {
  const docs = [...sameNameDoctors, { doctor_id: "c", full_name: "Trần Thị C", email: "bs.c@example.test" }];
  const result = parseCsv("ngay,ten_bac_si,email\n15/04/2027,Nguyễn Văn A,\n16/04/2027,Nguyễn Văn A,sai-email\n17/04/2027,Nguyễn Văn A,unknown@example.test\n18/04/2027,Nguyễn Văn A,bs.c@example.test", docs, 2027, 3);
  assert.deepEqual(result.matched, []);
  assert.equal(result.unmatched.length, 4);
  assert.match(result.unmatched[0].reason, /Tên trùng.*email/);
  assert.match(result.unmatched[1].reason, /Email không hợp lệ/);
  assert.match(result.unmatched[2].reason, /Không tìm thấy.*email/);
  assert.match(result.unmatched[3].reason, /Email không thuộc/);
});

test("Tên tiếng Việt ở hai dạng Unicode vẫn được nhận diện là trùng", () => {
  const docs = [sameNameDoctors[0], { ...sameNameDoctors[1], full_name: "Nguyễn Văn A".normalize("NFD") }];
  const result = parseCsv("ngay,ten_bac_si\n15/04/2027,Nguyễn Văn A", docs, 2027, 3);
  assert.deepEqual(result.matched, []);
  assert.match(result.unmatched[0].reason, /Tên trùng/);
  assert.deepEqual(parseCsv("ngay,ten_bac_si,email\n15/04/2027,Nguyễn Văn A,bs.b@example.test", docs, 2027, 3).matched, [{ doctorId: "b", day: 15 }]);
});

test("Tên duy nhất nhập được khi thiếu cột email hoặc ô email trống", () => {
  const docs = [sameNameDoctors[0]];
  for (const text of ["ngay,ten_bac_si\n15/04/2027,Nguyễn Văn A", "ngay,ten_bac_si,email\n15/04/2027,Nguyễn Văn A,"]) {
    const result = parseCsv(text, docs, 2027, 3);
    assert.deepEqual(result.matched, [{ doctorId: "a", day: 15 }]);
    assert.deepEqual(result.unmatched, []);
  }
});

test("duplicate directory emails and missing synchronized emails fail safely", () => {
  const docs = [sameNameDoctors[0], { ...sameNameDoctors[1], email: "BS.A@example.test" }];
  const result = parseCsv("ngay,email\n15/04/2027,bs.a@example.test", docs, 2027, 3);
  assert.deepEqual(result.matched, []);
  assert.match(result.unmatched[0].reason, /Email trùng/);
  assert.equal(parseCsv("ngay,email\n15/04/2027,bs.a@example.test", doctors, 2027, 3).matched.length, 0);
});

test("rejects duplicate and unknown headers rather than shifting identities", () => {
  for (const headers of ["ngay,email,email", "ngay,mail", "ngay,ten_bac_si,doctor_id"]) {
    assert.throws(() => parseCsv(headers, sameNameDoctors, 2027, 3), /CSV cần/);
  }
});

test("sample CSV contains scheduling emails and resolves doctors with identical names", () => {
  const sample = generateSampleCsvContent(sameNameDoctors, 2027, 4);
  assert.match(sample, /^ngay,ten_bac_si,email/);
  assert.deepEqual(parseCsv(sample, sameNameDoctors, 2027, 3).matched,
    [{ doctorId: "a", day: 2 }, { doctorId: "b", day: 5 }]);
});

test("File mẫu chỉ điền email cho tên trùng, xét cả bác sĩ ngoài ba dòng mẫu", () => {
  const docs = [sameNameDoctors[0], { doctor_id: "c", full_name: "Trần Thị C", email: "bs.c@example.test" },
    { doctor_id: "d", full_name: "Lê Văn D", email: "bs.d@example.test" }, sameNameDoctors[1]];
  const sample = generateSampleCsvContent(docs, 2027, 4);
  assert.match(sample, /"Nguyễn Văn A","bs.a@example.test"/);
  assert.match(sample, /"Trần Thị C",""/);
  assert.match(sample, /"Lê Văn D",""/);
  assert.deepEqual(parseCsv(sample, docs, 2027, 3).matched,
    [{ doctorId: "a", day: 2 }, { doctorId: "c", day: 5 }, { doctorId: "d", day: 8 }]);
});
