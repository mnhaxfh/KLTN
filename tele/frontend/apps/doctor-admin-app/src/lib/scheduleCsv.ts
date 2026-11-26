export type DoctorSummary = {
  doctor_id: string;
  full_name: string;
  email?: string | null;
  specialty?: string | null;
};
export type DaysByDoctor = Record<string, number[]>;
export type CsvMatchedRow = { doctorId: string; day: number };
export type CsvUnmatchedRow = { row: number; name: string; email?: string; rawDate: string; reason: string };
export type CsvParseResult = {
  matched: CsvMatchedRow[];
  unmatched: CsvUnmatchedRow[];
  outOfMonth: number;
};

function normalizeForMatch(value: string): string {
  return value.normalize("NFC").toLowerCase().trim().replace(/\s+/g, " ");
}

function matchDoctor(
  name: string, email: string,
  doctorsByName: Map<string, Set<string>>, doctorsByEmail: Map<string, Set<string>>,
): { doctorId: string } | { reason: string } {
  const nameIds = name ? doctorsByName.get(normalizeForMatch(name)) : undefined;
  if (name) {
    if (!nameIds?.size) return { reason: "Không tìm thấy bác sĩ đã được duyệt theo tên; kiểm tra họ tên đầy đủ." };
    if (nameIds.size === 1) return { doctorId: [...nameIds][0] };
    if (!email) return { reason: "Tên trùng với nhiều bác sĩ; bổ sung email để phân biệt hoặc chọn thủ công." };
  }

  // Có tên duy nhất thì đã xác định được bác sĩ. Email chỉ phân biệt tên trùng;
  // file cũ chỉ có email vẫn được hỗ trợ.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { reason: "Email không hợp lệ." };
  const emailIds = doctorsByEmail.get(email);
  if (!emailIds?.size) return { reason: "Không tìm thấy bác sĩ đã được duyệt theo email; kiểm tra email và đồng bộ dentAI." };
  const candidates = nameIds ? [...nameIds].filter(id => emailIds.has(id)) : [...emailIds];
  if (!candidates.length) return { reason: "Email không thuộc bác sĩ nào có tên đã nhập; kiểm tra lại tên và email." };
  if (candidates.length !== 1) return { reason: "Email trùng với nhiều bác sĩ có cùng thông tin; không tự động phân công." };
  return { doctorId: candidates[0] };
}

/** Comma-separated UTF-8 CSV, including escaped quotes and multiline fields. */
function csvRows(text: string): { row: number; fields: string[] }[] {
  const rows: { row: number; fields: string[] }[] = [];
  let fields: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let line = 1;
  let rowLine = 1;
  text = text.replace(/^\uFEFF/, "");
  const endField = () => { fields.push(field.trim()); field = ""; closedQuote = false; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closedQuote = true; }
      } else {
        field += char;
        if (char === "\n") line++;
      }
    } else if (char === ",") {
      endField();
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      endField();
      if (fields.some(value => value !== "")) rows.push({ row: rowLine, fields });
      fields = [];
      rowLine = ++line;
    } else if (char === '"' && !closedQuote && field.trim() === "") {
      field = "";
      quoted = true;
    } else if (char === '"' || closedQuote && char.trim() !== "") {
      throw new Error(`Dòng ${line}: dấu ngoặc kép trong CSV không hợp lệ.`);
    } else if (!closedQuote) {
      field += char;
    }
  }
  if (quoted) throw new Error(`Dòng ${rowLine}: trường CSV chưa đóng dấu ngoặc kép.`);
  endField();
  if (fields.some(value => value !== "")) rows.push({ row: rowLine, fields });
  return rows;
}

export function parseCsv(text: string, doctors: DoctorSummary[], year: number, monthIndex: number): CsvParseResult {
  const rows = csvRows(text);
  if (rows.length === 0) throw new Error("File CSV không có dữ liệu.");
  const header = rows[0].fields.map(normalizeForMatch);
  const allowedHeaders = new Set(["ngay", "ten_bac_si", "email"]);
  if (!header.includes("ngay") || !header.some(value => value === "email" || value === "ten_bac_si")
      || new Set(header).size !== header.length || header.some(value => !allowedHeaders.has(value))) {
    throw new Error("CSV cần tiêu đề có cột ngay và email hoặc ten_bac_si. Hãy dùng file mẫu.");
  }
  const dateIndex = header.indexOf("ngay");
  const nameIndex = header.indexOf("ten_bac_si");
  const emailIndex = header.indexOf("email");
  const result: CsvParseResult = { matched: [], unmatched: [], outOfMonth: 0 };
  const doctorsByName = new Map<string, Set<string>>();
  const doctorsByEmail = new Map<string, Set<string>>();
  for (const doctor of doctors) {
    const name = normalizeForMatch(doctor.full_name);
    const ids = doctorsByName.get(name) ?? new Set<string>();
    ids.add(doctor.doctor_id);
    doctorsByName.set(name, ids);
    if (doctor.email?.trim()) {
      const email = doctor.email.trim().toLowerCase();
      const emailIds = doctorsByEmail.get(email) ?? new Set<string>();
      emailIds.add(doctor.doctor_id);
      doctorsByEmail.set(email, emailIds);
    }
  }
  const seen = new Set<string>();
  for (const { row, fields } of rows.slice(1)) {
    const rawDate = fields[dateIndex] ?? "";
    const name = fields[nameIndex] ?? "";
    const email = (fields[emailIndex] ?? "").trim().toLowerCase();
    const reject = (reason: string) => result.unmatched.push({ row, name, email, rawDate, reason });
    if (fields.length !== header.length || !rawDate || !(name || email)) {
      reject("Cần ngày và email hoặc tên bác sĩ, với đủ số cột theo tiêu đề.");
      continue;
    }
    const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(rawDate);
    if (!date) {
      reject("Ngày phải có định dạng DD/MM/YYYY.");
      continue;
    }
    const [day, month, rowYear] = date.slice(1).map(Number);
    if (rowYear < 1 || month < 1 || month > 12 || day < 1 || day > new Date(rowYear, month, 0).getDate()) {
      reject("Ngày không tồn tại trong lịch.");
      continue;
    }
    if (rowYear !== year || month !== monthIndex + 1) {
      result.outOfMonth++;
      continue;
    }
    const match = matchDoctor(name, email, doctorsByName, doctorsByEmail);
    if ("reason" in match) {
      reject(match.reason);
      continue;
    }
    const { doctorId } = match;
    const key = `${doctorId}:${day}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.matched.push({ doctorId, day });
    }
  }
  return result;
}

export function generateSampleCsvContent(doctors: DoctorSummary[], year: number, month: number): string {
  const samples = doctors.slice(0, 3);
  if (!samples.length) samples.push({ doctor_id: "", full_name: "Nguyễn Văn A", email: "bacsi.a@example.com" });
  const rows = ["ngay,ten_bac_si,email"];
  const mm = String(month).padStart(2, "0");
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  samples.forEach((doctor, index) => {
    const sameNameIds = new Set(doctors.filter(candidate => normalizeForMatch(candidate.full_name) === normalizeForMatch(doctor.full_name)).map(candidate => candidate.doctor_id));
    const email = sameNameIds.size > 1 || !doctor.full_name.trim() ? doctor.email ?? "" : "";
    rows.push(`${String(2 + index * 3).padStart(2, "0")}/${mm}/${year},${quote(doctor.full_name)},${quote(email)}`);
  });
  return rows.join("\r\n");
}

export function countConflictingDoctors(matched: CsvMatchedRow[], pending: DaysByDoctor): number {
  return [...new Set(matched.map(row => row.doctorId))].filter(id => (pending[id]?.length ?? 0) > 0).length;
}

export function applyCsvToSchedule(current: DaysByDoctor, mode: "merge" | "overwrite", matched: CsvMatchedRow[]): DaysByDoctor {
  const csvDays: DaysByDoctor = {};
  for (const { doctorId, day } of matched) (csvDays[doctorId] ??= []).push(day);
  const next = { ...current };
  for (const [doctorId, days] of Object.entries(csvDays)) {
    next[doctorId] = [...new Set([...(mode === "merge" ? current[doctorId] ?? [] : []), ...days])].sort((a, b) => a - b);
  }
  return next;
}
