import { useState } from "react";

const DOCTORS = [
  { id: "all", name: "Tất cả giảng viên / Bác sĩ (Toàn bộ)" },
  { id: "luu-van-tuong", name: "TS. Lưu Văn Tướng", role: "BÁC SĨ CỌC 1" },
  { id: "vo-thi-minh-hao", name: "ThS. Võ Thị Minh Hào", role: "BÁC SĨ CỌC 1" },
  { id: "nguyen-thi-nghia-ly", name: "TS. Nguyễn Thị Nghĩa Ly", role: "BÁC SĨ CỌC 1" },
  { id: "nguyen-dai-phong", name: "ThS. Nguyễn Đại Phong", role: "BÁC SĨ CỌC 1" },
  { id: "dinh-dieu-hong", name: "BSNT. Đinh Diệu Hồng", role: "BÁC SĨ CỌC 2" },
  { id: "do-t-thu-huong", name: "ThS. Đỗ T. Thu Hương", role: "BÁC SĨ CỌC 2" },
  { id: "nguyen-t-khanh-ly", name: "Ths.Bs Nguyễn.T.Khánh Ly", role: "BÁC SĨ CỌC 2" },
  { id: "pham-thi-thu-hien", name: "PGS. Phạm Thị Thu Hiền", role: "CHUYÊN GIA CỌC 1" },
  { id: "trinh-dinh-hai", name: "GS. Trịnh Đình Hải", role: "CHUYÊN GIA CỌC 1" },
];

const SCHEDULE_DATA: Record<number, { slot: 1 | 2; name: string; role: string; time?: string }[]> = {
  1: [],
  2: [{ slot: 1, name: "Ca cấp cứu 24/24", role: "BS. Trực viên" }],
  3: [
    { slot: 1, name: "TS. Nguyễn Thị Nghĩa Ly", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "Ths.Bs Nguyễn.T.Khánh Ly", role: "BÁC SĨ CỌC 2" },
  ],
  4: [
    { slot: 1, name: "ThS. Nguyễn Đại Phong", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Trần T. Ngọc Anh", role: "BÁC SĨ CỌC 2" },
    { slot: 2, name: "BSNT. Đỗ T. Thu Hương", role: "BÁC SĨ CỌC 2" },
  ],
  5: [
    { slot: 1, name: "ThS. Nguyễn Đại Phong", role: "BÁC SĨ CỌC 1", time: "08:00 - 17:00" },
    { slot: 2, name: "BSNT. Đỗ T. Thu Hương", role: "BÁC SĨ CỌC 2" },
  ],
  7: [
    { slot: 1, name: "TS. Lưu Văn Tướng", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Đinh Diệu Hồng", role: "BÁC SĨ CỌC 2" },
  ],
  8: [
    { slot: 1, name: "ThS. Võ Thị Minh Hào", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Đỗ T. Thu Hương", role: "BÁC SĨ CỌC 2" },
  ],
  9: [
    { slot: 1, name: "BSNT. Trương Thị Mai Anh Lý", role: "BÁC SĨ CỌC 2" },
    { slot: 2, name: "Ths.Bs Nguyễn Thị Hạnh", role: "BÁC SĨ CỌC 2" },
  ],
  10: [
    { slot: 1, name: "ThS. Phụng Hữu Đại", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Thị Oanh", role: "BÁC SĨ CỌC 2" },
  ],
  11: [
    { slot: 1, name: "PGS. Phạm Thị Thu Hiền", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Đỗ T. Thu Hương", role: "BÁC SĨ CỌC 2" },
  ],
  12: [
    { slot: 1, name: "ThS. Nguyễn Đại Phong", role: "BÁC SĨ CỌC 1", time: "08:00 - 17:00" },
    { slot: 2, name: "Ths.Bs Nguyễn.T.Khánh Ly", role: "BÁC SĨ CỌC 2" },
  ],
  14: [
    { slot: 1, name: "TS. Lưu Văn Tướng", role: "BÁC SĨ CỌC 1 (TRƯỞNG CA)" },
    { slot: 2, name: "Ths.BS Vũ Lê Phương", role: "BÁC SĨ CỌC 2" },
  ],
  15: [
    { slot: 1, name: "PGS. Phạm Thị Thu Hiền", role: "BÁC SĨ CỌC 1" },
  ],
  16: [
    { slot: 1, name: "TS. Hoàng Thị Đợi", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Trần T. Ngọc Anh Ly", role: "BÁC SĨ CỌC 2" },
  ],
  17: [
    { slot: 1, name: "PGS. Lương Ngọc Khuê", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Đinh Diệu Hồng", role: "BÁC SĨ CỌC 2" },
  ],
  18: [
    { slot: 1, name: "ThS. Nguyễn Anh Chí", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "Bs Phạm Minh Trí", role: "BÁC SĨ CỌC 2" },
  ],
  19: [
    { slot: 1, name: "BSCKll. Nguyễn Cao Thắng", role: "BÁC SĨ CỌC 1", time: "08:00 - 17:00" },
    { slot: 2, name: "Bs Nguyễn Thị Oanh", role: "BÁC SĨ CỌC 2" },
  ],
  21: [
    { slot: 1, name: "TS. Trương Đình Khởi", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "Ths.Bs Nguyễn Thị Hạnh", role: "BÁC SĨ CỌC 2" },
  ],
  22: [
    { slot: 1, name: "BSCKll. Nguyễn Cao Thắng", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "Bs Nguyễn Thị Oanh", role: "BÁC SĨ CỌC 2" },
  ],
  23: [
    { slot: 1, name: "TS. Hoàng Thị Đợi", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "Bs Phạm Minh Trí", role: "BÁC SĨ CỌC 2" },
  ],
  24: [
    { slot: 1, name: "ThS. Phụng Hữu Đại", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "Ths.BS Vũ Lê Phương", role: "BÁC SĨ CỌC 2" },
  ],
  25: [
    { slot: 1, name: "ThS. Nguyễn Anh Chí", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "Ths.Bs Nguyễn.T.Khánh Ly", role: "BÁC SĨ CỌC 2" },
  ],
  26: [
    { slot: 1, name: "GS. Trịnh Đình Hải", role: "CHUYÊN GIA CỌC 1", time: "08:00 - 17:00" },
    { slot: 2, name: "Ths.Bs Nguyễn Thị Hạnh", role: "BÁC SĨ CỌC 2" },
  ],
  28: [
    { slot: 1, name: "TS. Trương Đình Khởi", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Trần T. Ngọc Anh", role: "BÁC SĨ CỌC 2" },
  ],
  29: [
    { slot: 1, name: "ThS. Võ Thị Minh Hào", role: "BÁC SĨ CỌC 1" },
    { slot: 2, name: "BSNT. Đinh Diệu Hồng", role: "BÁC SĨ CỌC 2" },
  ],
  30: [
    { slot: 1, name: "BSNT. Trương Thị Mai Anh", role: "BÁC SĨ CỌC 2" },
    { slot: 2, name: "BSNT. Đỗ T. Thu Hương", role: "BÁC SĨ CỌC 2" },
  ],
};

const WEEKDAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const WEEKDAY_FULL = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ Nhật"];

function getDayOfWeekIndex(date: Date) {
  const d = date.getDay();
  return d === 0 ? 6 : d - 1;
}

function getDoctorBadgeColor(role: string) {
  if (role.includes("CỌC 1") || role.includes("TRƯỞNG CA")) return "bg-[#E8F4FD] text-[#1565C0] border-[#BBDEFB]";
  if (role.includes("CỌC 2")) return "bg-[#E8F5E9] text-[#2E7D32] border-[#C8E6C9]";
  if (role.includes("CHUYÊN GIA")) return "bg-[#F3E5F5] text-[#6A1B9A] border-[#E1BEE7]";
  return "bg-gray-100 text-gray-700 border-gray-200";
}

export default function DoctorScheduleManager() {
  const [selectedDoctor, setSelectedDoctor] = useState("all");
  const [viewDate, setViewDate] = useState(new Date(2026, 8, 1)); // Sep 2026
  const [selectedDay, setSelectedDay] = useState<number | null>(14);
  const [activeView, setActiveView] = useState<"month" | "week" | "list">("month");

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const monthLabel = `Tháng ${month + 1}/${year}`;
  const today = new Date();

  const firstDayIndex = getDayOfWeekIndex(new Date(year, month, 1));
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const calendarCells: (number | null)[] = [
    ...Array(firstDayIndex).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (calendarCells.length % 7 !== 0) calendarCells.push(null);

  const isToday = (d: number) =>
    d === today.getDate() && month === today.getMonth() && year === today.getFullYear();

  const isSunday = (cellIndex: number) => cellIndex % 7 === 6;
  const isSaturday = (cellIndex: number) => cellIndex % 7 === 5;

  const selectedDayData = selectedDay ? SCHEDULE_DATA[selectedDay] || [] : [];
  const selectedDayDate = selectedDay ? new Date(year, month, selectedDay) : null;
  const selectedDayLabel = selectedDayDate
    ? `${WEEKDAY_FULL[getDayOfWeekIndex(selectedDayDate)]}, ngày ${selectedDay} Tháng ${month + 1}, ${year}`
    : "";

  return (
    <div className="min-h-screen bg-[#F5F7FA] font-[Inter,sans-serif]">
      {/* Top nav */}
      <header className="bg-white border-b border-gray-200 shadow-sm sticky top-0 z-20">
        <div className="flex items-center h-14 px-4 gap-0">
          {/* Logo */}
          <div className="flex items-center gap-2 pr-4 border-r border-gray-200 min-w-[180px]">
            <div className="w-7 h-7 bg-[#1565C0] rounded-lg flex items-center justify-center text-white text-xs font-bold">+</div>
            <div>
              <div className="text-[#1565C0] font-bold text-sm leading-none">Telehealth</div>
              <div className="text-[#1565C0] text-[10px] leading-none">Doctor &amp; Admin</div>
              <div className="text-gray-400 text-[9px]">HỆ THỐNG PHÂN TRỰC BV RĂNG HÀM MẶT</div>
            </div>
          </div>

          {/* Nav items */}
          <nav className="flex items-center flex-1 px-2">
            {[
              { label: "Tất cả lịch hẹn", active: false },
              { label: "Quản lý lịch bác sĩ", active: true },
              { label: "Danh sách bác sĩ", active: false },
              { label: "Báo cáo ca trực", active: false },
            ].map((item) => (
              <button
                key={item.label}
                className={`px-3 py-4 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  item.active
                    ? "border-[#1565C0] text-[#1565C0]"
                    : "border-transparent text-gray-500 hover:text-gray-700"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Right side */}
          <div className="flex items-center gap-3 pl-3 border-l border-gray-200">
            <button className="relative p-1.5 text-gray-500 hover:text-gray-700">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-red-500 rounded-full"></span>
            </button>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 bg-[#1565C0] rounded-full flex items-center justify-center text-white text-xs font-bold">LT</div>
              <div className="hidden md:block">
                <div className="text-xs font-semibold text-gray-800">LÊ TẤN</div>
                <div className="text-[10px] text-gray-500">letan@clinic.com</div>
              </div>
            </div>
            <button className="text-xs text-gray-500 hover:text-gray-700 border border-gray-200 rounded px-2 py-1">Đăng xuất</button>
          </div>
        </div>
      </header>

      <div className="max-w-[1280px] mx-auto px-4 py-4 space-y-4">
        {/* Page header */}
        <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm">
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-bold text-gray-900">Quản lý lịch trực &amp; làm việc Bác sĩ</h1>
                <span className="inline-flex items-center gap-1 bg-green-50 text-green-700 border border-green-200 text-xs px-2 py-0.5 rounded-full font-medium">
                  <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
                  Đã đồng bộ Telehealth
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Cơ sở chỉ định: <span className="font-medium text-gray-700">Phòng khám Răng Hàm Mặt – Nhà G6</span>
                <span className="mx-2 text-gray-300">|</span>
                <span className="font-medium text-gray-700">Khoa Khám bệnh &amp; Điều trị Ngoại trú</span>
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-600 hover:bg-gray-50 font-medium">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Xuất Excel / PDF
              </button>
              <button className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-blue-200 bg-blue-50 rounded-lg text-xs text-blue-700 hover:bg-blue-100 font-medium">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 4v16m8-8H4" />
                </svg>
                Phân ca mới
              </button>
              <button className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1565C0] rounded-lg text-xs text-white hover:bg-blue-800 font-medium shadow-sm">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                </svg>
                Lưu lịch tháng
              </button>
            </div>
          </div>

          {/* Filters row */}
          <div className="mt-3 flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <label className="text-xs text-gray-500 whitespace-nowrap">Chọn Bác sĩ xem ca:</label>
              <select
                value={selectedDoctor}
                onChange={(e) => setSelectedDoctor(e.target.value)}
                className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-blue-400 min-w-[240px]"
              >
                {DOCTORS.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-gray-500 whitespace-nowrap">Cơ sở / Khoa phòng:</label>
              <select className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-blue-400 min-w-[200px]">
                <option>Phòng khám Răng Hàm Mặt – Nhà G6</option>
              </select>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={() => setViewDate(new Date(year, month - 1, 1))}
                className="w-7 h-7 flex items-center justify-center border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-500"
              >
                ‹
              </button>
              <span className="text-sm font-semibold text-gray-800 px-1">{monthLabel}</span>
              <button
                onClick={() => setViewDate(new Date(year, month + 1, 1))}
                className="w-7 h-7 flex items-center justify-center border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-500"
              >
                ›
              </button>
              <button className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-700 hover:bg-gray-50">Hôm nay</button>
              {(["month", "week", "list"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setActiveView(v)}
                  className={`px-3 py-1.5 border rounded-lg text-xs font-medium transition-colors ${
                    activeView === v
                      ? "bg-[#1565C0] text-white border-[#1565C0]"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {v === "month" ? "Lịch tháng" : v === "week" ? "Lịch tuần" : "Danh sách ca"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Schedule Rules Banner */}
        <div className="bg-[#1565C0] rounded-xl p-4 text-white shadow-md">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-semibold bg-white/20 px-2 py-0.5 rounded-full uppercase tracking-wide">QUY CHẾ CA TRỰC LÀM SÁNG</span>
                <span className="text-[10px] text-blue-200">Áp dụng từ: 01/09/2026 – 30/09/2026</span>
              </div>
              <h2 className="text-base font-bold">LỊCH TRỰC CỦA GV TẠI PHÒNG KHÁM RĂNG HÀM MẶT – NHÀ G6</h2>
              <div className="flex items-center gap-4 mt-2 text-xs text-blue-100 flex-wrap">
                <span className="flex items-center gap-1">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  Thứ 2 – Thứ 6: 8h00 – 20h00
                </span>
                <span className="flex items-center gap-1">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  Thứ 7: 8h00 – 17h00
                </span>
                <span className="flex items-center gap-1">
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  Thành phần kíp trực: 1BS Cọc 1 (Trưởng ca) + 1BS Cọc 2 (Nội trú / Hỗ trợ)
                </span>
              </div>
            </div>
            <div className="flex gap-4">
              <div className="bg-white/10 rounded-xl px-4 py-2.5 text-center border border-white/20 min-w-[80px]">
                <div className="text-2xl font-bold">48</div>
                <div className="text-[10px] text-blue-200 mt-0.5">Tổng ca trực</div>
              </div>
              <div className="bg-white/10 rounded-xl px-4 py-2.5 text-center border border-white/20 min-w-[80px]">
                <div className="text-2xl font-bold">16</div>
                <div className="text-[10px] text-blue-200 mt-0.5">BS tham gia<br />GV/BS</div>
              </div>
              <div className="bg-[#FFF9C4]/20 rounded-xl px-4 py-2.5 text-center border border-yellow-300/30 min-w-[80px]">
                <div className="text-2xl font-bold text-yellow-300">0</div>
                <div className="text-[10px] text-yellow-200 mt-0.5">Ca chưa gán<br />(Đầy đủ)</div>
              </div>
            </div>
          </div>
        </div>

        {/* Calendar */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          {/* Weekday headers */}
          <div className="grid grid-cols-7 border-b border-gray-200">
            {WEEKDAY_LABELS.map((label, i) => (
              <div
                key={label}
                className={`py-2 text-center text-xs font-semibold border-r last:border-r-0 border-gray-100 ${
                  i === 6 ? "text-red-500 bg-red-50/50" : "text-gray-600"
                }`}
              >
                <div>{label}</div>
                <div className="text-[10px] font-normal text-gray-400">{WEEKDAY_FULL[i]}</div>
              </div>
            ))}
          </div>

          {/* Calendar cells */}
          <div className="grid grid-cols-7">
            {calendarCells.map((day, idx) => {
              const col = idx % 7;
              const isSun = col === 6;
              const isSat = col === 5;
              const isSelected = day === selectedDay;
              const daySchedule = day ? (SCHEDULE_DATA[day] || []) : [];
              const isHoliday = day === 2; // Sep 2 = National Day
              const isPast = day
                ? new Date(year, month, day) < new Date(today.getFullYear(), today.getMonth(), today.getDate())
                : false;

              return (
                <div
                  key={idx}
                  onClick={() => day && setSelectedDay(day)}
                  className={`min-h-[110px] border-r border-b last:border-r-0 border-gray-100 p-1.5 cursor-pointer transition-colors relative ${
                    !day ? "bg-gray-50/50" : ""
                  } ${isSun && day ? "bg-red-50/30" : ""} ${
                    isSelected ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : day ? "hover:bg-gray-50" : ""
                  } ${isPast && day ? "opacity-60" : ""}`}
                >
                  {day && (
                    <>
                      {/* Day number */}
                      <div className="flex items-start justify-between mb-1">
                        <span
                          className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${
                            isToday(day)
                              ? "bg-[#1565C0] text-white"
                              : isSun
                              ? "text-red-500"
                              : "text-gray-700"
                          }`}
                        >
                          {day}
                        </span>
                        {isToday(day) && (
                          <span className="text-[9px] bg-blue-100 text-blue-700 px-1 py-0.5 rounded font-medium">Hôm nay</span>
                        )}
                        {isHoliday && (
                          <span className="text-[9px] bg-red-100 text-red-600 px-1 py-0.5 rounded font-medium">Quốc Khánh</span>
                        )}
                      </div>

                      {isSun ? (
                        <div className="text-[9px] text-gray-400 italic">Nghỉ định kỳ</div>
                      ) : daySchedule.length === 0 && !isHoliday ? (
                        day <= 5 && day >= 1 ? (
                          <div className="text-[9px] text-gray-400">Không có lịch</div>
                        ) : day >= 28 ? (
                          <div className="text-[9px] text-gray-400 italic">Kế hoạch mới</div>
                        ) : null
                      ) : (
                        <div className="space-y-0.5">
                          {!isSun && (
                            <div className="text-[9px] text-gray-400 font-medium mb-0.5">
                              {isSat ? "08:00 – 17:00" : "08:00 – 20:00"}
                            </div>
                          )}
                          {daySchedule.slice(0, 2).map((entry, ei) => (
                            <div
                              key={ei}
                              className={`text-[10px] px-1.5 py-0.5 rounded border ${getDoctorBadgeColor(entry.role)} leading-tight`}
                            >
                              <div className="font-semibold truncate">{entry.name}</div>
                              <div className="text-[9px] opacity-75 uppercase tracking-wide truncate">{entry.role}</div>
                            </div>
                          ))}
                          {daySchedule.length > 2 && (
                            <div className="text-[9px] text-gray-400">+{daySchedule.length - 2} thêm</div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-4 text-xs text-gray-500 flex-wrap px-1">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-[#E8F4FD] border border-[#BBDEFB]"></span>
            Bác sĩ Cọc 1 (Trưởng ca / Giảng viên chính)
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-[#E8F5E9] border border-[#C8E6C9]"></span>
            Bác sĩ Cọc 2 (Bác sĩ nội trú / Trợ lý khám)
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-amber-100 border border-amber-200"></span>
            Ca Thứ 7 (8h00 – 17h00)
          </div>
          <p className="ml-auto text-[11px] italic text-gray-400">* Nhấp vào ô bất kỳ để gán đổi bác sĩ hoặc chỉnh giờ trực tăng cường</p>
        </div>

        {/* Day Detail Panel */}
        {selectedDay && (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="bg-[#1565C0] px-5 py-3.5 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-white/20 rounded-xl flex flex-col items-center justify-center border border-white/30">
                  <span className="text-[10px] text-blue-200 uppercase font-medium leading-none">
                    {selectedDayDate ? WEEKDAY_FULL[getDayOfWeekIndex(selectedDayDate)].replace("Thứ ", "T") : ""}
                  </span>
                  <span className="text-xl font-bold text-white leading-none">{selectedDay}</span>
                </div>
                <div>
                  <h3 className="text-white font-bold text-sm">
                    Chi tiết phân bổ ca trực: {selectedDayLabel}
                  </h3>
                  <p className="text-blue-200 text-xs">
                    Phòng khám Răng Hàm Mặt – Nhà G6 &bull; Thời gian trực: 08h00 – 20h00 (12 tiếng)
                  </p>
                </div>
                <span className="bg-green-400/20 border border-green-300/40 text-green-200 text-xs px-2.5 py-1 rounded-full font-medium">
                  Ca biên hành
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button className="px-3 py-1.5 border border-white/30 rounded-lg text-xs text-white hover:bg-white/10 font-medium">
                  Đổi ca trực
                </button>
                <button className="px-3 py-1.5 border border-blue-300/40 bg-blue-400/20 rounded-lg text-xs text-white hover:bg-blue-300/30 font-medium">
                  + Bác sĩ tăng cường
                </button>
                <button className="px-3 py-1.5 bg-white rounded-lg text-xs text-[#1565C0] hover:bg-blue-50 font-semibold shadow-sm">
                  Gửi thông báo Zalo / SMS
                </button>
              </div>
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
              {selectedDayData.length === 0 ? (
                <div className="col-span-2 text-center py-8 text-gray-400 text-sm">
                  Chưa có ca trực nào được phân bổ cho ngày này.
                </div>
              ) : (
                selectedDayData.map((entry, i) => {
                  const colors = entry.slot === 1
                    ? { bg: "bg-[#E3F2FD]", border: "border-[#BBDEFB]", badge: "bg-[#1565C0] text-white", accent: "text-[#1565C0]" }
                    : { bg: "bg-[#E8F5E9]", border: "border-[#C8E6C9]", badge: "bg-[#2E7D32] text-white", accent: "text-[#2E7D32]" };

                  return (
                    <div key={i} className={`${colors.bg} ${colors.border} border rounded-xl p-4`}>
                      <div className="flex items-start justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className={`${colors.badge} text-[10px] font-bold px-2 py-0.5 rounded`}>
                            CỌC {entry.slot}
                          </span>
                          <span className={`text-[10px] font-medium ${colors.accent}`}>
                            {entry.slot === 1 ? "Trưởng kíp trực làm sáng" : "Bác sĩ phụ tá & Khám tư vấn Telehealth"}
                          </span>
                        </div>
                        <span className="text-[10px] text-green-700 bg-green-100 border border-green-200 px-2 py-0.5 rounded-full font-medium">
                          ✓ Đã xác nhận
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 ${entry.slot === 1 ? "bg-[#1565C0]" : "bg-[#2E7D32]"} rounded-full flex items-center justify-center text-white font-bold text-sm`}>
                          {entry.name.split(" ").slice(-2).map(w => w[0]).join("").slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-bold text-gray-900 text-sm">{entry.name}</div>
                          <div className="text-xs text-gray-500">
                            {entry.slot === 1 ? "Giảng viên / Bác sĩ Răng Hàm Mặt cao cấp" : "Bác sĩ chuyên khoa Phẫu thuật trong miệng"}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 pt-3 border-t border-black/5 flex items-center gap-4 text-xs text-gray-600 flex-wrap">
                        <span className="flex items-center gap-1">
                          <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          {entry.time || "08:00 – 20:00"}
                        </span>
                        <span className="flex items-center gap-1">
                          <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                          </svg>
                          Phòng khám RHM {entry.slot === 1 ? "101" : "102"}
                        </span>
                        <span className="flex items-center gap-1">
                          <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 20l4-16m2 16l4-16M6 9h14M4 15h14" />
                          </svg>
                          Nội bộ: {entry.slot === 1 ? "104" : "108"}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="text-center text-[11px] text-gray-400 pb-4 border-t border-gray-200 pt-3 flex items-center justify-between flex-wrap gap-2">
          <span>© 2026 Telehealth Clinic System – Bản quyền thuộc Bộ môn &amp; Phòng khám Răng Hàm Mặt Nhà G6.</span>
          <div className="flex gap-4">
            <a href="#" className="hover:text-gray-600">Quy định đổi ca</a>
            <a href="#" className="hover:text-gray-600">Hướng dẫn chấm công giảng viên</a>
            <a href="#" className="hover:text-gray-600">Hỗ trợ kỹ thuật: 1900 8198</a>
          </div>
        </div>
      </div>
    </div>
  );
}
