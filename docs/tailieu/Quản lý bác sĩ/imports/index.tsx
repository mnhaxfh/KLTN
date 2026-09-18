import svgPaths from "./svg-ak2qn6ollr";

function Heading() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Heading 1">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#0f172a] text-[24px] tracking-[-0.6px] whitespace-nowrap">
        <p className="leading-[32px]">{`Quản lý lịch trực & làm việc Bác sĩ`}</p>
      </div>
    </div>
  );
}

function BackgroundBorder() {
  return (
    <div className="bg-[#ecfdf5] content-stretch flex items-center px-[11px] py-[3px] relative rounded-[9999px] shrink-0" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[9999px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#047857] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">● Đã đồng bộ Telehealth</p>
      </div>
    </div>
  );
}

function Container1() {
  return (
    <div className="content-stretch flex gap-[12px] items-center relative shrink-0 w-full" data-name="Container">
      <Heading />
      <BackgroundBorder />
    </div>
  );
}

function Container3() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[14px] whitespace-nowrap">
        <p>
          <span className="leading-[20px]">{`Cơ sở chỉ định: `}</span>
          <span className="[word-break:break-word] font-['Inter:Bold',sans-serif] font-bold leading-[20px] not-italic">Phòng khám Răng Hàm Mặt - Nhà G6</span>
        </p>
      </div>
    </div>
  );
}

function Container4() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#cbd5e1] text-[14px] whitespace-nowrap">
        <p className="leading-[20px]">|</p>
      </div>
    </div>
  );
}

function Container5() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[14px] whitespace-nowrap">
        <p className="leading-[20px]">{`Khoa Khám bệnh & Điều trị Ngoại trú`}</p>
      </div>
    </div>
  );
}

function Container2() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0 w-full" data-name="Container">
      <Container3 />
      <Container4 />
      <Container5 />
    </div>
  );
}

function LeftTitleAndBreadcrumbFacilityBadge() {
  return (
    <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0" data-name="Left: Title and Breadcrumb/Facility Badge">
      <Container1 />
      <Container2 />
    </div>
  );
}

function Svg() {
  return (
    <div className="relative shrink-0 size-[16px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 16 16" width="16">
        <g id="SVG">
          <path d={svgPaths.p1c474200} id="Vector" stroke="#64748B" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.33333" />
        </g>
      </svg>
    </div>
  );
}

function ExportButton() {
  return (
    <div className="bg-white content-stretch flex gap-[6px] items-center px-[15px] py-[9px] relative rounded-[8px] shrink-0" data-name="Export Button">
      <div aria-hidden className="absolute border border-[#cbd5e1] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <Svg />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Xuất Excel / PDF</p>
      </div>
    </div>
  );
}

function Svg1() {
  return (
    <div className="relative shrink-0 size-[16px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 16 16" width="16">
        <g id="SVG">
          <path d={svgPaths.p3b0e2580} id="Vector" stroke="#2563EB" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.33333" />
        </g>
      </svg>
    </div>
  );
}

function AddDutyShiftButton() {
  return (
    <div className="bg-[#eff6ff] content-stretch flex gap-[6px] items-center px-[15px] py-[9px] relative rounded-[8px] shrink-0" data-name="Add Duty Shift Button">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <Svg1 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Phân công ca mới</p>
      </div>
    </div>
  );
}

function Svg2() {
  return (
    <div className="relative shrink-0 size-[16px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 16 16" width="16">
        <g id="SVG">
          <path d={svgPaths.p6522c0} id="Vector" stroke="white" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.33333" />
        </g>
      </svg>
    </div>
  );
}

function SaveMonthPlanPrimaryButtonLikeImage() {
  return (
    <div className="bg-[#2563eb] content-stretch drop-shadow-[0px_1px_1px_rgba(59,130,246,0.3)] flex gap-[8px] items-center px-[21px] py-[9px] relative rounded-[8px] shrink-0" data-name="Save Month Plan (Primary Button like image 3)">
      <div aria-hidden className="absolute border border-[rgba(0,0,0,0)] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <Svg2 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[12px] text-center text-white whitespace-nowrap">
        <p className="leading-[16px]">Lưu lịch tháng</p>
      </div>
    </div>
  );
}

function RightActionPrimaryButtons() {
  return (
    <div className="content-stretch flex gap-[10px] items-center relative shrink-0" data-name="Right: Action Primary Buttons">
      <ExportButton />
      <AddDutyShiftButton />
      <SaveMonthPlanPrimaryButtonLikeImage />
    </div>
  );
}

function Container() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <LeftTitleAndBreadcrumbFacilityBadge />
        <RightActionPrimaryButtons />
      </div>
    </div>
  );
}

function Label() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Label">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[12px] w-full">
        <p className="leading-[16px]">Chọn Bác sĩ xem ca:</p>
      </div>
    </div>
  );
}

function Image() {
  return (
    <div className="relative shrink-0 size-[18px]" data-name="image">
      <svg className="absolute block inset-0 size-full" fill="none" height="18" preserveAspectRatio="none" viewBox="0 0 18 18" width="18">
        <g id="image">
          <path d="M5.4 7.2L9 10.8L12.6 7.2" id="Vector" stroke="#6B7280" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.35" />
        </g>
      </svg>
    </div>
  );
}

function Container7() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] w-full">
          <p className="leading-[16px]">Tất cả giảng viên / Bác sĩ (Toàn bộ)</p>
        </div>
      </div>
    </div>
  );
}

function Options() {
  return (
    <div className="bg-[rgba(248,250,252,0.5)] relative rounded-[8px] shrink-0 w-full" data-name="Options">
      <div aria-hidden className="absolute border border-[#cbd5e1] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="flex flex-col justify-center size-full">
        <div className="content-stretch flex flex-col items-start justify-center pl-[13px] pr-[33px] py-[9px] relative size-full">
          <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start justify-center overflow-clip pl-[261px] pr-[9px] py-[8px] relative rounded-[inherit] size-full">
            <Image />
          </div>
          <Container7 />
        </div>
      </div>
    </div>
  );
}

function Container6() {
  return (
    <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0 w-[288px]" data-name="Container">
      <Label />
      <Options />
    </div>
  );
}

function Label1() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Label">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[12px] w-full">
        <p className="leading-[16px]">Cơ sở / Khoa phòng:</p>
      </div>
    </div>
  );
}

function Image1() {
  return (
    <div className="relative shrink-0 size-[18px]" data-name="image">
      <svg className="absolute block inset-0 size-full" fill="none" height="18" preserveAspectRatio="none" viewBox="0 0 18 18" width="18">
        <g id="image">
          <path d="M5.4 7.2L9 10.8L12.6 7.2" id="Vector" stroke="#6B7280" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.35" />
        </g>
      </svg>
    </div>
  );
}

function Container9() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] w-full">
          <p className="leading-[16px]">Phòng khám Răng Hàm Mặt - Nhà G6</p>
        </div>
      </div>
    </div>
  );
}

function Options1() {
  return (
    <div className="bg-[rgba(248,250,252,0.5)] relative rounded-[8px] shrink-0 w-full" data-name="Options">
      <div aria-hidden className="absolute border border-[#cbd5e1] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="flex flex-col justify-center size-full">
        <div className="content-stretch flex flex-col items-start justify-center pl-[13px] pr-[33px] py-[9px] relative size-full">
          <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start justify-center overflow-clip pl-[229px] pr-[9px] py-[8px] relative rounded-[inherit] size-full">
            <Image1 />
          </div>
          <Container9 />
        </div>
      </div>
    </div>
  );
}

function Container8() {
  return (
    <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0 w-[256px]" data-name="Container">
      <Label1 />
      <Options1 />
    </div>
  );
}

function DropdownSelectDoctorOrAll() {
  return (
    <div className="relative shrink-0" data-name="Dropdown: Select Doctor or All">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[12px] items-center relative size-full">
        <Container6 />
        <Container8 />
      </div>
    </div>
  );
}

function Svg3() {
  return (
    <div className="relative shrink-0 size-[16px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 16 16" width="16">
        <g id="SVG">
          <path d={svgPaths.p3f953000} id="Vector" stroke="#334155" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.66667" />
        </g>
      </svg>
    </div>
  );
}

function Button() {
  return (
    <div className="bg-white relative rounded-[8px] shrink-0 size-[32px]" data-name="Button">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-center p-px relative size-full">
        <Svg3 />
      </div>
    </div>
  );
}

function Container10() {
  return (
    <div className="min-w-[130px] relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center min-w-[inherit] px-[18.22px] py-[4px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[14px] text-center tracking-[-0.35px] whitespace-nowrap">
          <p className="leading-[20px]">Tháng 9/2026</p>
        </div>
      </div>
    </div>
  );
}

function Svg4() {
  return (
    <div className="relative shrink-0 size-[16px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 16 16" width="16">
        <g id="SVG">
          <path d={svgPaths.p43eff00} id="Vector" stroke="#334155" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.66667" />
        </g>
      </svg>
    </div>
  );
}

function Button1() {
  return (
    <div className="bg-white relative rounded-[8px] shrink-0 size-[32px]" data-name="Button">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-center p-px relative size-full">
        <Svg4 />
      </div>
    </div>
  );
}

function BackgroundBorder1() {
  return (
    <div className="bg-[#f1f5f9] content-stretch flex items-center p-[5px] relative rounded-[12px] shrink-0" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[12px]" />
      <Button />
      <Container10 />
      <Button1 />
    </div>
  );
}

function Button2() {
  return (
    <div className="content-stretch flex flex-col items-center justify-center px-[13px] py-[7px] relative rounded-[8px] shrink-0" data-name="Button">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Hôm nay</p>
      </div>
    </div>
  );
}

function MonthNavigationPreviousMonthLabelNextTodayButton() {
  return (
    <div className="relative shrink-0" data-name="Month Navigation: Previous, Month Label, Next, Today Button">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[8px] items-center justify-center relative size-full">
        <BackgroundBorder1 />
        <Button2 />
      </div>
    </div>
  );
}

function Button3() {
  return (
    <div className="bg-white relative rounded-[6px] shrink-0" data-name="Button">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center justify-center px-[12px] py-[4px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Lịch tháng</p>
        </div>
      </div>
    </div>
  );
}

function Button4() {
  return (
    <div className="relative rounded-[6px] shrink-0" data-name="Button">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center justify-center px-[12px] py-[4px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Lịch tuần</p>
        </div>
      </div>
    </div>
  );
}

function Button5() {
  return (
    <div className="relative rounded-[6px] shrink-0" data-name="Button">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center justify-center px-[12px] py-[4px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Danh sách ca</p>
        </div>
      </div>
    </div>
  );
}

function ViewSwitcherTabs() {
  return (
    <div className="bg-[#f1f5f9] relative rounded-[8px] shrink-0" data-name="View Switcher Tabs">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-start p-[5px] relative size-full">
        <Button3 />
        <Button4 />
        <Button5 />
      </div>
    </div>
  );
}

function ControlsRowDoctorDropdownMonthSwitcherViewSwitcher() {
  return (
    <div className="relative shrink-0 w-full" data-name="Controls Row: Doctor Dropdown, Month Switcher, View Switcher">
      <div aria-hidden className="absolute border-[#f1f5f9] border-solid border-t inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between pt-[17px] relative size-full">
        <DropdownSelectDoctorOrAll />
        <MonthNavigationPreviousMonthLabelNextTodayButton />
        <ViewSwitcherTabs />
      </div>
    </div>
  );
}

function SectionPageHeaderAndFilters() {
  return (
    <div className="bg-white drop-shadow-[0px_1px_1px_rgba(0,0,0,0.05)] relative rounded-[16px] shrink-0 w-full" data-name="Section - PageHeaderAndFilters">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[16px]" />
      <div className="content-stretch flex flex-col gap-[20px] items-start p-[21px] relative size-full">
        <Container />
        <ControlsRowDoctorDropdownMonthSwitcherViewSwitcher />
      </div>
    </div>
  );
}

function Svg5() {
  return (
    <div className="relative shrink-0 size-[224px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="224" preserveAspectRatio="none" viewBox="0 0 224 224" width="224">
        <g id="SVG">
          <path d={svgPaths.p384a7880} fill="white" id="Vector" />
        </g>
      </svg>
    </div>
  );
}

function Container11() {
  return (
    <div className="absolute bottom-[-40px] content-stretch flex flex-col items-start opacity-10 right-[-32px]" data-name="Container">
      <Svg5 />
    </div>
  );
}

function OverlayBorder() {
  return (
    <div className="bg-[rgba(59,130,246,0.4)] content-stretch flex flex-col items-start px-[9px] py-[3px] relative rounded-[4px] shrink-0" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[rgba(96,165,250,0.3)] border-solid inset-0 pointer-events-none rounded-[4px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#bfdbfe] text-[11px] tracking-[0.275px] uppercase whitespace-nowrap">
        <p className="leading-[16.5px]">QUY CHẾ CA TRỰC LÂM SÀNG</p>
      </div>
    </div>
  );
}

function Container15() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#bfdbfe] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Áp dụng từ: 01/09/2026 - 30/09/2026</p>
      </div>
    </div>
  );
}

function Container14() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0 w-full" data-name="Container">
      <OverlayBorder />
      <Container15 />
    </div>
  );
}

function Container16() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[18px] text-white tracking-[-0.45px] whitespace-nowrap">
        <p className="leading-[28px]">LỊCH TRỰC CỦA GV TẠI PHÒNG KHÁM RĂNG HÀM MẶT - NHÀ G6</p>
      </div>
    </div>
  );
}

function Heading1() {
  return (
    <div className="content-stretch flex items-center relative shrink-0 w-full" data-name="Heading 2">
      <Container16 />
    </div>
  );
}

function Svg6() {
  return (
    <div className="relative shrink-0 size-[14px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="14" preserveAspectRatio="none" viewBox="0 0 14 14" width="14">
        <g id="SVG">
          <path d={svgPaths.pd863ac0} id="Vector" stroke="#93C5FD" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.16667" />
        </g>
      </svg>
    </div>
  );
}

function Strong() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Strong">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#dbeafe] text-[12px] whitespace-nowrap">
        <p className="leading-[19.5px]">Thứ 2 - Thứ 6:</p>
      </div>
    </div>
  );
}

function Container18() {
  return (
    <div className="content-stretch flex gap-[6px] items-center relative shrink-0" data-name="Container">
      <Svg6 />
      <Strong />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Light',sans-serif] font-light justify-center leading-[0] not-italic relative shrink-0 text-[#dbeafe] text-[12px] whitespace-nowrap">
        <p className="leading-[19.5px]">8h00 - 20h00</p>
      </div>
    </div>
  );
}

function Svg7() {
  return (
    <div className="relative shrink-0 size-[14px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="14" preserveAspectRatio="none" viewBox="0 0 14 14" width="14">
        <g id="SVG">
          <path d={svgPaths.pd863ac0} id="Vector" stroke="#93C5FD" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.16667" />
        </g>
      </svg>
    </div>
  );
}

function Strong1() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Strong">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#dbeafe] text-[12px] whitespace-nowrap">
        <p className="leading-[19.5px]">Thứ 7:</p>
      </div>
    </div>
  );
}

function Container19() {
  return (
    <div className="content-stretch flex gap-[6px] items-center relative shrink-0" data-name="Container">
      <Svg7 />
      <Strong1 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Light',sans-serif] font-light justify-center leading-[0] not-italic relative shrink-0 text-[#dbeafe] text-[12px] whitespace-nowrap">
        <p className="leading-[19.5px]">8h00 - 17h00</p>
      </div>
    </div>
  );
}

function Svg8() {
  return (
    <div className="relative shrink-0 size-[14px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="14" preserveAspectRatio="none" viewBox="0 0 14 14" width="14">
        <g clipPath="url(#clip0_0_12)" id="SVG">
          <path d={svgPaths.p2b8f1a70} id="Vector" stroke="#FCD34D" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.16667" />
        </g>
        <defs>
          <clipPath id="clip0_0_12">
            <rect fill="white" height="14" width="14" />
          </clipPath>
        </defs>
      </svg>
    </div>
  );
}

function Strong2() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Strong">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#dbeafe] text-[12px] whitespace-nowrap">
        <p className="leading-[19.5px]">Thành phần kíp trực:</p>
      </div>
    </div>
  );
}

function Container20() {
  return (
    <div className="content-stretch flex gap-[6px] items-center relative shrink-0" data-name="Container">
      <Svg8 />
      <Strong2 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Light',sans-serif] font-light justify-center leading-[0] not-italic relative shrink-0 text-[#dbeafe] text-[12px] whitespace-nowrap">
        <p className="leading-[19.5px]">1 BS Cọc 1 (Trưởng ca) + 1 BS Cọc 2 (Nội trú / Hỗ trợ)</p>
      </div>
    </div>
  );
}

function Container17() {
  return (
    <div className="content-stretch flex gap-[16px] items-center pt-[2px] relative shrink-0 w-full" data-name="Container">
      <Container18 />
      <Container19 />
      <Container20 />
    </div>
  );
}

function Container13() {
  return (
    <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0" data-name="Container">
      <Container14 />
      <Heading1 />
      <Container17 />
    </div>
  );
}

function Container21() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#bfdbfe] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Tổng ca trực</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorderOverlayBlur() {
  return (
    <div className="backdrop-blur-[6px] bg-[rgba(255,255,255,0.1)] content-stretch flex flex-col items-center px-[15px] py-[9px] relative rounded-[12px] shrink-0" data-name="Overlay+Border+OverlayBlur">
      <div aria-hidden className="absolute border border-[rgba(255,255,255,0.15)] border-solid inset-0 pointer-events-none rounded-[12px]" />
      <Container21 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[16px] text-center text-white whitespace-nowrap">
        <p className="leading-[24px]">48 ca</p>
      </div>
    </div>
  );
}

function Container22() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center pl-[1.79px] pr-[1.8px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#bfdbfe] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">BS tham gia</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorderOverlayBlur1() {
  return (
    <div className="backdrop-blur-[6px] bg-[rgba(255,255,255,0.1)] content-stretch flex flex-col items-start px-[15px] py-[9px] relative rounded-[12px] shrink-0" data-name="Overlay+Border+OverlayBlur">
      <div aria-hidden className="absolute border border-[rgba(255,255,255,0.15)] border-solid inset-0 pointer-events-none rounded-[12px]" />
      <Container22 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[16px] text-center text-white whitespace-nowrap">
        <p className="leading-[24px]">16 GV/BS</p>
      </div>
    </div>
  );
}

function Container23() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center px-[16.31px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#a7f3d0] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Ca chưa gán</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorderOverlayBlur2() {
  return (
    <div className="backdrop-blur-[6px] bg-[rgba(16,185,129,0.2)] content-stretch flex flex-col items-start px-[15px] py-[9px] relative rounded-[12px] shrink-0" data-name="Overlay+Border+OverlayBlur">
      <div aria-hidden className="absolute border border-[rgba(52,211,153,0.3)] border-solid inset-0 pointer-events-none rounded-[12px]" />
      <Container23 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#6ee7b7] text-[16px] text-center whitespace-nowrap">
        <p className="leading-[24px]">0 ca (Đầy đủ)</p>
      </div>
    </div>
  );
}

function QuickStatsPillBadges() {
  return (
    <div className="content-stretch flex gap-[10px] items-center relative shrink-0" data-name="Quick Stats Pill Badges">
      <OverlayBorderOverlayBlur />
      <OverlayBorderOverlayBlur1 />
      <OverlayBorderOverlayBlur2 />
    </div>
  );
}

function Container12() {
  return (
    <div className="content-stretch flex items-center justify-between relative shrink-0 w-full" data-name="Container">
      <Container13 />
      <QuickStatsPillBadges />
    </div>
  );
}

function SectionDutyRulesBanner() {
  return (
    <div className="bg-gradient-to-r from-[#1e3a8a] relative rounded-[16px] shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)] shrink-0 to-[#312e81] via-1/2 via-[#1e40af] w-full" data-name="Section - DutyRulesBanner">
      <div className="overflow-clip rounded-[inherit] size-full">
        <div className="content-stretch flex flex-col items-start p-[20px] relative size-full">
          <Container11 />
          <Container12 />
        </div>
      </div>
    </div>
  );
}

function Container24() {
  return (
    <div className="content-stretch flex flex-col items-center mb-[-0.5px] relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center tracking-[0.55px] uppercase whitespace-nowrap">
        <p className="leading-[16px]">T2</p>
      </div>
    </div>
  );
}

function Background() {
  return (
    <div className="bg-[#f8fafc] relative shrink-0 w-[173.42px]" data-name="Background">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center py-[12px] relative size-full">
        <Container24 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Thứ 2</p>
        </div>
      </div>
    </div>
  );
}

function Container25() {
  return (
    <div className="mb-[-0.5px] relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center tracking-[0.55px] uppercase whitespace-nowrap">
          <p className="leading-[16px]">T3</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundVerticalBorder() {
  return (
    <div className="bg-[#f8fafc] relative shrink-0 w-[173.42px]" data-name="Background+VerticalBorder">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center pl-px py-[12px] relative size-full">
        <Container25 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Thứ 3</p>
        </div>
      </div>
    </div>
  );
}

function Container26() {
  return (
    <div className="mb-[-0.5px] relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center tracking-[0.55px] uppercase whitespace-nowrap">
          <p className="leading-[16px]">T4</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundVerticalBorder1() {
  return (
    <div className="bg-[#f8fafc] relative shrink-0 w-[173.44px]" data-name="Background+VerticalBorder">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center pl-px py-[12px] relative size-full">
        <Container26 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Thứ 4</p>
        </div>
      </div>
    </div>
  );
}

function Container27() {
  return (
    <div className="mb-[-0.5px] relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center tracking-[0.55px] uppercase whitespace-nowrap">
          <p className="leading-[16px]">T5</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundVerticalBorder2() {
  return (
    <div className="bg-[#f8fafc] relative shrink-0 w-[173.42px]" data-name="Background+VerticalBorder">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center pl-px py-[12px] relative size-full">
        <Container27 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Thứ 5</p>
        </div>
      </div>
    </div>
  );
}

function Container28() {
  return (
    <div className="mb-[-0.5px] relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center tracking-[0.55px] uppercase whitespace-nowrap">
          <p className="leading-[16px]">T6</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundVerticalBorder3() {
  return (
    <div className="bg-[#f8fafc] relative shrink-0 w-[173.44px]" data-name="Background+VerticalBorder">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center pl-px py-[12px] relative size-full">
        <Container28 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Thứ 6</p>
        </div>
      </div>
    </div>
  );
}

function Container29() {
  return (
    <div className="mb-[-0.5px] relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center tracking-[0.55px] uppercase whitespace-nowrap">
          <p className="leading-[16px]">T7</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundVerticalBorder4() {
  return (
    <div className="bg-[#f8fafc] relative shrink-0 w-[173.42px]" data-name="Background+VerticalBorder">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center pl-px py-[12px] relative size-full">
        <Container29 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Thứ 7</p>
        </div>
      </div>
    </div>
  );
}

function Container30() {
  return (
    <div className="mb-[-0.5px] relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#f87171] text-[11px] text-center tracking-[0.55px] uppercase whitespace-nowrap">
          <p className="leading-[16px]">CN</p>
        </div>
      </div>
    </div>
  );
}

function OverlayVerticalBorder() {
  return (
    <div className="bg-[rgba(254,242,242,0.6)] relative shrink-0 w-[173.44px]" data-name="Overlay+VerticalBorder">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center pl-px py-[12px] relative size-full">
        <Container30 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#b91c1c] text-[12px] text-center whitespace-nowrap">
          <p className="leading-[16px]">Chủ Nhật</p>
        </div>
      </div>
    </div>
  );
}

function CalendarColumnHeadersTh2ChNht() {
  return (
    <div className="bg-[#f1f5f9] relative shrink-0 w-full" data-name="Calendar Column Headers: Thứ 2 -> Chủ Nhật">
      <div aria-hidden className="absolute border-[#e2e8f0] border-b border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-start justify-center pb-px relative size-full">
        <Background />
        <BackgroundVerticalBorder />
        <BackgroundVerticalBorder1 />
        <BackgroundVerticalBorder2 />
        <BackgroundVerticalBorder3 />
        <BackgroundVerticalBorder4 />
        <OverlayVerticalBorder />
      </div>
    </div>
  );
}

function Container32() {
  return (
    <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[12px] w-full">
        <p className="leading-[16px]">31 Thg 8</p>
      </div>
    </div>
  );
}

function Container31() {
  return (
    <div className="content-stretch flex items-center relative shrink-0 w-full" data-name="Container">
      <Container32 />
    </div>
  );
}

function Container33() {
  return (
    <div className="content-stretch flex flex-col items-center relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Italic',sans-serif] font-normal italic justify-center leading-[0] relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
        <p className="leading-[16.5px]">Không có lịch</p>
      </div>
    </div>
  );
}

function Component318ThangTrc() {
  return (
    <div className="bg-[rgba(248,250,252,0.7)] col-1 justify-self-stretch min-h-[128px] relative row-1 self-start shrink-0" data-name="31/8 (Tháng trước)">
      <div className="content-stretch flex flex-col gap-[24px] items-start min-h-[inherit] pb-[77.25px] pt-[8px] px-[8px] relative size-full">
        <Container31 />
        <Container33 />
      </div>
    </div>
  );
}

function Container35() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">1</p>
      </div>
    </div>
  );
}

function Container36() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">Nghỉ lễ chuẩn bị</p>
      </div>
    </div>
  );
}

function Container34() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container35 />
        <Container36 />
      </div>
    </div>
  );
}

function Border() {
  return (
    <div className="h-[64px] relative rounded-[8px] shrink-0 w-full" data-name="Border">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-dashed inset-0 pointer-events-none rounded-[8px]" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-center p-px relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#cbd5e1] text-[11px] text-center whitespace-nowrap">
          <p className="leading-[16.5px]">Trực nghỉ lễ</p>
        </div>
      </div>
    </div>
  );
}

function Component19Th() {
  return (
    <div className="bg-white col-2 justify-self-stretch min-h-[128px] relative row-1 self-start shrink-0" data-name="1/9 (Thứ 3)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[4px] items-start min-h-[inherit] pb-[48.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container34 />
        <Border />
      </div>
    </div>
  );
}

function Container38() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#78350f] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">2</p>
      </div>
    </div>
  );
}

function Background1() {
  return (
    <div className="bg-[#fef3c7] content-stretch flex flex-col items-start px-[6px] py-[2px] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#b45309] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">Quốc Khánh</p>
      </div>
    </div>
  );
}

function Container37() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container38 />
        <Background1 />
      </div>
    </div>
  );
}

function Container39() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#92400e] text-[11px] w-full">
          <p className="leading-[16.5px]">Ca cấp cứu 24/24</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder2() {
  return (
    <div className="bg-white relative rounded-[4px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#fde68a] border-solid inset-0 pointer-events-none rounded-[4px]" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[0.5px] items-start pb-[8px] pt-[7px] px-[7px] relative size-full">
        <Container39 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[10px] whitespace-nowrap">
          <p className="leading-[15px]">BS. Trực viện</p>
        </div>
      </div>
    </div>
  );
}

function Component29Th4QucKhanh() {
  return (
    <div className="bg-[rgba(255,251,235,0.4)] col-3 justify-self-stretch min-h-[128px] relative row-1 self-start shrink-0" data-name="2/9 (Thứ 4 - Quốc khánh)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[8px] items-start min-h-[inherit] pb-[58.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container37 />
        <BackgroundBorder2 />
      </div>
    </div>
  );
}

function Container41() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">3</p>
      </div>
    </div>
  );
}

function Container42() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container40() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container41 />
        <Container42 />
      </div>
    </div>
  );
}

function Container44() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">TS. Nguyễn Thế Nghĩa</p>
        </div>
      </div>
    </div>
  );
}

function Cc() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Cọc 1">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container44 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container45() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.625px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px] mb-0">Ths.Bs Nguyễn.T.Khánh</p>
          <p className="leading-[13.75px]">Ly</p>
        </div>
      </div>
    </div>
  );
}

function Cc1() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Cọc 2">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container45 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container43() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <Cc />
        <Cc1 />
      </div>
    </div>
  );
}

function Component39Th5BtDuTun1TheonhGc() {
  return (
    <div className="bg-white col-4 justify-self-stretch min-h-[128px] relative row-1 self-start shrink-0" data-name="3/9 (Thứ 5 - Bắt đầu tuần 1 theo ảnh gốc: 3/9 - 5/9)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container40 />
        <Container43 />
      </div>
    </div>
  );
}

function Container47() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">4</p>
      </div>
    </div>
  );
}

function Container48() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container46() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-row items-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
          <Container47 />
          <Container48 />
        </div>
      </div>
    </div>
  );
}

function Container50() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Nguyễn Đại Phong</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder1() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container50 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container51() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Trần T. Ngọc Anh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder3() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container51 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container49() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder1 />
        <BackgroundBorder3 />
      </div>
    </div>
  );
}

function Component49Th() {
  return (
    <div className="bg-white col-5 justify-self-stretch min-h-[128px] relative row-1 self-start shrink-0" data-name="4/9 (Thứ 6)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[21.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container46 />
        <Container49 />
      </div>
    </div>
  );
}

function Container53() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">5</p>
      </div>
    </div>
  );
}

function Background2() {
  return (
    <div className="bg-[#fffbeb] content-stretch flex flex-col items-start px-[4px] py-[2px] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#d97706] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 17:00</p>
      </div>
    </div>
  );
}

function Container52() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container53 />
        <Background2 />
      </div>
    </div>
  );
}

function Container55() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Nguyễn Đại Phong</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder2() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container55 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container56() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Đỗ T. Thu Hương</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder4() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container56 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container54() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder2 />
        <BackgroundBorder4 />
      </div>
    </div>
  );
}

function Component59Th() {
  return (
    <div className="bg-white col-6 justify-self-stretch min-h-[128px] relative row-1 self-start shrink-0" data-name="5/9 (Thứ 7)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[18.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container52 />
        <Container54 />
      </div>
    </div>
  );
}

function Container58() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#ef4444] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">6</p>
      </div>
    </div>
  );
}

function Container59() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">Nghỉ định kỳ</p>
      </div>
    </div>
  );
}

function Container57() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container58 />
        <Container59 />
      </div>
    </div>
  );
}

function Svg9() {
  return (
    <div className="relative shrink-0 size-[16px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 16 16" width="16">
        <g id="SVG">
          <path d={svgPaths.p3e3d4300} id="Vector" stroke="#CBD5E1" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.33333" />
        </g>
      </svg>
    </div>
  );
}

function Container60() {
  return (
    <div className="h-[80px] relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-col items-center justify-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[3.5px] items-center justify-center p-[4px] relative size-full">
          <Svg9 />
          <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
            <p className="leading-[16.5px]">Chỉ trực cấp cứu</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Component69ChNht() {
  return (
    <div className="bg-[rgba(248,250,252,0.8)] col-7 justify-self-stretch min-h-[128px] relative row-1 self-start shrink-0" data-name="6/9 (Chủ Nhật)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[4px] items-start min-h-[inherit] pb-[32.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container57 />
        <Container60 />
      </div>
    </div>
  );
}

function Container62() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">7</p>
      </div>
    </div>
  );
}

function Container63() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container61() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container62 />
        <Container63 />
      </div>
    </div>
  );
}

function Container65() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">TS. Lưu Văn Tường</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder3() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container65 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container66() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Đinh Diệu Hồng</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder5() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container66 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container64() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder3 />
        <BackgroundBorder5 />
      </div>
    </div>
  );
}

function Component79Th() {
  return (
    <div className="bg-white col-1 justify-self-stretch min-h-[128px] relative row-2 self-start shrink-0" data-name="7/9 (Thứ 2)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container61 />
        <Container64 />
      </div>
    </div>
  );
}

function Container68() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">8</p>
      </div>
    </div>
  );
}

function Container69() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container67() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container68 />
        <Container69 />
      </div>
    </div>
  );
}

function Container71() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Võ Thị Minh Hảo</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder4() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container71 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container72() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Đỗ T. Thu Hương</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder6() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container72 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container70() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder4 />
        <BackgroundBorder6 />
      </div>
    </div>
  );
}

function Component89Th() {
  return (
    <div className="bg-white col-2 justify-self-stretch min-h-[128px] relative row-2 self-start shrink-0" data-name="8/9 (Thứ 3)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container67 />
        <Container70 />
      </div>
    </div>
  );
}

function Container74() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">9</p>
      </div>
    </div>
  );
}

function Container75() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container73() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container74 />
        <Container75 />
      </div>
    </div>
  );
}

function Container77() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Trương Thị Mai Anh</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder5() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container77 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container78() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.Bs Nguyễn Thị Hạnh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder7() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container78 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container76() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder5 />
        <BackgroundBorder7 />
      </div>
    </div>
  );
}

function Component99Th() {
  return (
    <div className="bg-white col-3 justify-self-stretch min-h-[128px] relative row-2 self-start shrink-0" data-name="9/9 (Thứ 4)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container73 />
        <Container76 />
      </div>
    </div>
  );
}

function Container80() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">10</p>
      </div>
    </div>
  );
}

function Container81() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container79() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container80 />
        <Container81 />
      </div>
    </div>
  );
}

function Container83() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Phùng Hữu Đại</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder6() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container83 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container84() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.Bs Nguyễn Thị Oanh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder8() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container84 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container82() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder6 />
        <BackgroundBorder8 />
      </div>
    </div>
  );
}

function Component109Th() {
  return (
    <div className="bg-white col-4 justify-self-stretch min-h-[128px] relative row-2 self-start shrink-0" data-name="10/9 (Thứ 5)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container79 />
        <Container82 />
      </div>
    </div>
  );
}

function Container86() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">11</p>
      </div>
    </div>
  );
}

function Container87() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container85() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-row items-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
          <Container86 />
          <Container87 />
        </div>
      </div>
    </div>
  );
}

function Container89() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">PGS. Phạm Thị Thu Hiền</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder7() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container89 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container90() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Đỗ T. Thu Hương</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder9() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container90 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container88() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder7 />
        <BackgroundBorder9 />
      </div>
    </div>
  );
}

function Component119Th() {
  return (
    <div className="bg-white col-5 justify-self-stretch min-h-[128px] relative row-2 self-start shrink-0" data-name="11/9 (Thứ 6)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container85 />
        <Container88 />
      </div>
    </div>
  );
}

function Container92() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">12</p>
      </div>
    </div>
  );
}

function Background3() {
  return (
    <div className="bg-[#fffbeb] content-stretch flex flex-col items-start px-[4px] py-[2px] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#d97706] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 17:00</p>
      </div>
    </div>
  );
}

function Container91() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container92 />
        <Background3 />
      </div>
    </div>
  );
}

function Container94() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">GS. Trịnh Đình Hải</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder8() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container94 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">CHUYÊN GIA CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container95() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.625px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px] mb-0">Ths.Bs Nguyễn.T.Khánh</p>
          <p className="leading-[13.75px]">Ly</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder10() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container95 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container93() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder8 />
        <BackgroundBorder10 />
      </div>
    </div>
  );
}

function Component129Th() {
  return (
    <div className="bg-white col-6 justify-self-stretch min-h-[128px] relative row-2 self-start shrink-0" data-name="12/9 (Thứ 7)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container91 />
        <Container93 />
      </div>
    </div>
  );
}

function Container97() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#ef4444] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">13</p>
      </div>
    </div>
  );
}

function Container98() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">Nghỉ định kỳ</p>
      </div>
    </div>
  );
}

function Container96() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container97 />
        <Container98 />
      </div>
    </div>
  );
}

function Container99() {
  return (
    <div className="h-[80px] relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-col items-center justify-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center justify-center p-[4px] relative size-full">
          <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
            <p className="leading-[16.5px]">Chỉ trực cấp cứu</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Component139ChNht() {
  return (
    <div className="bg-[rgba(248,250,252,0.8)] col-7 justify-self-stretch min-h-[128px] relative row-2 self-start shrink-0" data-name="13/9 (Chủ Nhật)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[4px] items-start min-h-[inherit] pb-[35.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container96 />
        <Container99 />
      </div>
    </div>
  );
}

function Container101() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">15</p>
      </div>
    </div>
  );
}

function Container102() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container100() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container101 />
        <Container102 />
      </div>
    </div>
  );
}

function Container104() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">PGS. Phạm Thị Thu Hiền</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder9() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container104 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container105() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.625px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px] mb-0">Ths.Bs Nguyễn.T.Khánh</p>
          <p className="leading-[13.75px]">Ly</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder11() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container105 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container103() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder9 />
        <BackgroundBorder11 />
      </div>
    </div>
  );
}

function Component159Th() {
  return (
    <div className="bg-white col-2 justify-self-stretch min-h-[128px] relative row-3 self-start shrink-0" data-name="15/9 (Thứ 3)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[11px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container100 />
        <Container103 />
      </div>
    </div>
  );
}

function Container107() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">16</p>
      </div>
    </div>
  );
}

function Container108() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container106() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container107 />
        <Container108 />
      </div>
    </div>
  );
}

function Container110() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">TS. Hoàng Thị Đợi</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder10() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container110 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container111() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Trần T. Ngọc Anh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder12() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container111 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container109() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder10 />
        <BackgroundBorder12 />
      </div>
    </div>
  );
}

function Component169Th() {
  return (
    <div className="bg-white col-3 justify-self-stretch min-h-[128px] relative row-3 self-start shrink-0" data-name="16/9 (Thứ 4)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container106 />
        <Container109 />
      </div>
    </div>
  );
}

function Container113() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">17</p>
      </div>
    </div>
  );
}

function Container114() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container112() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container113 />
        <Container114 />
      </div>
    </div>
  );
}

function Container116() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">PGS. Lương Ngọc Khuê</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder11() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container116 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container117() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Đinh Diệu Hồng</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder13() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container117 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container115() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder11 />
        <BackgroundBorder13 />
      </div>
    </div>
  );
}

function Component179Th() {
  return (
    <div className="bg-white col-4 justify-self-stretch min-h-[128px] relative row-3 self-start shrink-0" data-name="17/9 (Thứ 5)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container112 />
        <Container115 />
      </div>
    </div>
  );
}

function Container119() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">18</p>
      </div>
    </div>
  );
}

function Container120() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container118() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-row items-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
          <Container119 />
          <Container120 />
        </div>
      </div>
    </div>
  );
}

function Container122() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Nguyễn Anh Chi</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder12() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container122 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container123() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Bs Phạm Minh Trí</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder14() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container123 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container121() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder12 />
        <BackgroundBorder14 />
      </div>
    </div>
  );
}

function Component189Th() {
  return (
    <div className="bg-white col-5 justify-self-stretch min-h-[128px] relative row-3 self-start shrink-0" data-name="18/9 (Thứ 6)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[24.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container118 />
        <Container121 />
      </div>
    </div>
  );
}

function Container125() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">19</p>
      </div>
    </div>
  );
}

function Background4() {
  return (
    <div className="bg-[#fffbeb] content-stretch flex flex-col items-start px-[4px] py-[2px] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#d97706] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 17:00</p>
      </div>
    </div>
  );
}

function Container124() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container125 />
        <Background4 />
      </div>
    </div>
  );
}

function Container127() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.625px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px] mb-0">BSCKII. Nguyễn Cao</p>
          <p className="leading-[13.75px]">Thắng</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder13() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container127 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container128() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.Bs Nguyễn Thị Oanh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder15() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container128 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container126() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder13 />
        <BackgroundBorder15 />
      </div>
    </div>
  );
}

function Component199Th() {
  return (
    <div className="bg-white col-6 justify-self-stretch min-h-[128px] relative row-3 self-start shrink-0" data-name="19/9 (Thứ 7)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container124 />
        <Container126 />
      </div>
    </div>
  );
}

function Container130() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#ef4444] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">20</p>
      </div>
    </div>
  );
}

function Container131() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">Nghỉ định kỳ</p>
      </div>
    </div>
  );
}

function Container129() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container130 />
        <Container131 />
      </div>
    </div>
  );
}

function Container132() {
  return (
    <div className="h-[80px] relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-col items-center justify-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center justify-center p-[4px] relative size-full">
          <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
            <p className="leading-[16.5px]">Chỉ trực cấp cứu</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Component209ChNht() {
  return (
    <div className="bg-[rgba(248,250,252,0.8)] col-7 justify-self-stretch min-h-[128px] relative row-3 self-start shrink-0" data-name="20/9 (Chủ Nhật)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[4px] items-start min-h-[inherit] pb-[35.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container129 />
        <Container132 />
      </div>
    </div>
  );
}

function Container134() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">21</p>
      </div>
    </div>
  );
}

function Container135() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container133() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container134 />
        <Container135 />
      </div>
    </div>
  );
}

function Container137() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">TS. Trương Đình Khởi</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder14() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container137 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container138() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.Bs Nguyễn Thị Hạnh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder16() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container138 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container136() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder14 />
        <BackgroundBorder16 />
      </div>
    </div>
  );
}

function Component219Th() {
  return (
    <div className="bg-white col-1 justify-self-stretch min-h-[128px] relative row-4 self-start shrink-0" data-name="21/9 (Thứ 2)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[21.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container133 />
        <Container136 />
      </div>
    </div>
  );
}

function Container140() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">22</p>
      </div>
    </div>
  );
}

function Container141() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container139() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container140 />
        <Container141 />
      </div>
    </div>
  );
}

function Container143() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.625px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px] mb-0">BSCKII. Nguyễn Cao</p>
          <p className="leading-[13.75px]">Thắng</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder15() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container143 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container144() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.Bs Nguyễn Thị Oanh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder17() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container144 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container142() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder15 />
        <BackgroundBorder17 />
      </div>
    </div>
  );
}

function Component229Th() {
  return (
    <div className="bg-white col-2 justify-self-stretch min-h-[128px] relative row-4 self-start shrink-0" data-name="22/9 (Thứ 3)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container139 />
        <Container142 />
      </div>
    </div>
  );
}

function Container146() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">23</p>
      </div>
    </div>
  );
}

function Container147() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container145() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container146 />
        <Container147 />
      </div>
    </div>
  );
}

function Container149() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">TS. Hoàng Thị Đợi</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder16() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container149 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container150() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BS Phạm Minh Trí</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder18() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container150 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container148() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder16 />
        <BackgroundBorder18 />
      </div>
    </div>
  );
}

function Component239Th() {
  return (
    <div className="bg-white col-3 justify-self-stretch min-h-[128px] relative row-4 self-start shrink-0" data-name="23/9 (Thứ 4)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[21.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container145 />
        <Container148 />
      </div>
    </div>
  );
}

function Container152() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">24</p>
      </div>
    </div>
  );
}

function Container153() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container151() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container152 />
        <Container153 />
      </div>
    </div>
  );
}

function Container155() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Phùng Hữu Đại</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder17() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container155 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container156() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.BS Vũ Lê Phương</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder19() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container156 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container154() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder17 />
        <BackgroundBorder19 />
      </div>
    </div>
  );
}

function Component249Th() {
  return (
    <div className="bg-white col-4 justify-self-stretch min-h-[128px] relative row-4 self-start shrink-0" data-name="24/9 (Thứ 5)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[21.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container151 />
        <Container154 />
      </div>
    </div>
  );
}

function Container158() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">25</p>
      </div>
    </div>
  );
}

function Container159() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container157() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-row items-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
          <Container158 />
          <Container159 />
        </div>
      </div>
    </div>
  );
}

function Container161() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Nguyễn Anh Chi</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder18() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container161 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container162() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.625px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px] mb-0">Ths.Bs Nguyễn.T.Khánh</p>
          <p className="leading-[13.75px]">Ly</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder20() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container162 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container160() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder18 />
        <BackgroundBorder20 />
      </div>
    </div>
  );
}

function Component259Th() {
  return (
    <div className="bg-white col-5 justify-self-stretch min-h-[128px] relative row-4 self-start shrink-0" data-name="25/9 (Thứ 6)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container157 />
        <Container160 />
      </div>
    </div>
  );
}

function Container164() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">26</p>
      </div>
    </div>
  );
}

function Background5() {
  return (
    <div className="bg-[#fffbeb] content-stretch flex flex-col items-start px-[4px] py-[2px] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#d97706] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 17:00</p>
      </div>
    </div>
  );
}

function Container163() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container164 />
        <Background5 />
      </div>
    </div>
  );
}

function Container166() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">GS. Trịnh Đình Hải</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder19() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container166 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">CHUYÊN GIA CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container167() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.Bs Nguyễn Thị Hạnh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder21() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container167 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container165() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder19 />
        <BackgroundBorder21 />
      </div>
    </div>
  );
}

function Component269Th() {
  return (
    <div className="bg-white col-6 justify-self-stretch min-h-[128px] relative row-4 self-start shrink-0" data-name="26/9 (Thứ 7)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[18.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container163 />
        <Container165 />
      </div>
    </div>
  );
}

function Container169() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#ef4444] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">27</p>
      </div>
    </div>
  );
}

function Container170() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">Nghỉ định kỳ</p>
      </div>
    </div>
  );
}

function Container168() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container169 />
        <Container170 />
      </div>
    </div>
  );
}

function Container171() {
  return (
    <div className="h-[80px] relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-col items-center justify-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center justify-center p-[4px] relative size-full">
          <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
            <p className="leading-[16.5px]">Chỉ trực cấp cứu</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Component279ChNht() {
  return (
    <div className="bg-[rgba(248,250,252,0.8)] col-7 justify-self-stretch min-h-[128px] relative row-4 self-start shrink-0" data-name="27/9 (Chủ Nhật)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[4px] items-start min-h-[inherit] pb-[32.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container168 />
        <Container171 />
      </div>
    </div>
  );
}

function Container173() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">28</p>
      </div>
    </div>
  );
}

function Container174() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container172() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container173 />
        <Container174 />
      </div>
    </div>
  );
}

function Container176() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">TS. Trương Đình Khởi</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder20() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container176 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container177() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Trần T. Ngọc Anh</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder22() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container177 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container175() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder20 />
        <BackgroundBorder22 />
      </div>
    </div>
  );
}

function Component289Th() {
  return (
    <div className="bg-white col-1 justify-self-stretch min-h-[128px] relative row-5 self-start shrink-0" data-name="28/9 (Thứ 2)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container172 />
        <Container175 />
      </div>
    </div>
  );
}

function Container179() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">29</p>
      </div>
    </div>
  );
}

function Container180() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container178() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container179 />
        <Container180 />
      </div>
    </div>
  );
}

function Container182() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">ThS. Võ Thị Minh Hảo</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder21() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container182 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container183() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Đinh Diệu Hồng</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder23() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container183 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container181() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder21 />
        <BackgroundBorder23 />
      </div>
    </div>
  );
}

function Component299Th() {
  return (
    <div className="bg-white col-2 justify-self-stretch min-h-[128px] relative row-5 self-start shrink-0" data-name="29/9 (Thứ 3)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container178 />
        <Container181 />
      </div>
    </div>
  );
}

function Container185() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e293b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">30</p>
      </div>
    </div>
  );
}

function Container186() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">08:00 - 20:00</p>
      </div>
    </div>
  );
}

function Container184() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Container185 />
        <Container186 />
      </div>
    </div>
  );
}

function Container188() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Trương Thị Mai Anh</p>
        </div>
      </div>
    </div>
  );
}

function OverlayBorder22() {
  return (
    <div className="bg-[rgba(239,246,255,0.9)] relative rounded-[8px] shrink-0 w-full" data-name="Overlay+Border">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container188 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1</p>
        </div>
      </div>
    </div>
  );
}

function Container189() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] w-full">
          <p className="leading-[13.75px]">BSNT. Đỗ T. Thu Hương</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder24() {
  return (
    <div className="bg-[#ecfdf5] relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#a7f3d0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container189 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#059669] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container187() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <OverlayBorder22 />
        <BackgroundBorder24 />
      </div>
    </div>
  );
}

function Component309Th4NgayCuiThang() {
  return (
    <div className="bg-white col-3 justify-self-stretch min-h-[128px] relative row-5 self-start shrink-0" data-name="30/9 (Thứ 4 - Ngày cuối tháng 9)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[8px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container184 />
        <Container187 />
      </div>
    </div>
  );
}

function Container191() {
  return (
    <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[12px] w-full">
        <p className="leading-[16px]">1 Thg 10</p>
      </div>
    </div>
  );
}

function Container190() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center relative size-full">
        <Container191 />
      </div>
    </div>
  );
}

function Container192() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Italic',sans-serif] font-normal italic justify-center leading-[0] relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
          <p className="leading-[16.5px]">Kế hoạch mới</p>
        </div>
      </div>
    </div>
  );
}

function Component110ThangSau() {
  return (
    <div className="bg-[rgba(248,250,252,0.6)] col-4 justify-self-stretch min-h-[128px] relative row-5 self-start shrink-0" data-name="1/10 (Tháng sau)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[24px] items-start min-h-[inherit] pb-[62.5px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container190 />
        <Container192 />
      </div>
    </div>
  );
}

function Container194() {
  return (
    <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[12px] w-full">
        <p className="leading-[16px]">2 Thg 10</p>
      </div>
    </div>
  );
}

function Container193() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center relative size-full">
        <Container194 />
      </div>
    </div>
  );
}

function Container195() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Italic',sans-serif] font-normal italic justify-center leading-[0] relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
          <p className="leading-[16.5px]">Kế hoạch mới</p>
        </div>
      </div>
    </div>
  );
}

function Component210ThangSau() {
  return (
    <div className="bg-[rgba(248,250,252,0.6)] col-5 justify-self-stretch min-h-[128px] relative row-5 self-start shrink-0" data-name="2/10 (Tháng sau)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[24px] items-start min-h-[inherit] pb-[62.5px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container193 />
        <Container195 />
      </div>
    </div>
  );
}

function Container197() {
  return (
    <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[12px] w-full">
        <p className="leading-[16px]">3 Thg 10</p>
      </div>
    </div>
  );
}

function Container196() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center relative size-full">
        <Container197 />
      </div>
    </div>
  );
}

function Container198() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Italic',sans-serif] font-normal italic justify-center leading-[0] relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
          <p className="leading-[16.5px]">Kế hoạch mới</p>
        </div>
      </div>
    </div>
  );
}

function Component310ThangSau() {
  return (
    <div className="bg-[rgba(248,250,252,0.6)] col-6 justify-self-stretch min-h-[128px] relative row-5 self-start shrink-0" data-name="3/10 (Tháng sau)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[24px] items-start min-h-[inherit] pb-[62.5px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container196 />
        <Container198 />
      </div>
    </div>
  );
}

function Container200() {
  return (
    <div className="content-stretch flex flex-[1_0_0] flex-col items-start min-w-px relative" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#f87171] text-[12px] w-full">
        <p className="leading-[16px]">4 Thg 10</p>
      </div>
    </div>
  );
}

function Container199() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center relative size-full">
        <Container200 />
      </div>
    </div>
  );
}

function Container201() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-center relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Italic',sans-serif] font-normal italic justify-center leading-[0] relative shrink-0 text-[#94a3b8] text-[11px] text-center whitespace-nowrap">
          <p className="leading-[16.5px]">Nghỉ định kỳ</p>
        </div>
      </div>
    </div>
  );
}

function Component410ThangSau() {
  return (
    <div className="bg-[rgba(248,250,252,0.6)] col-7 justify-self-stretch min-h-[128px] relative row-5 self-start shrink-0" data-name="4/10 (Tháng sau)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[24px] items-start min-h-[inherit] pb-[62.5px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <Container199 />
        <Container201 />
      </div>
    </div>
  );
}

function Background6() {
  return (
    <div className="bg-[#2563eb] content-stretch flex items-center justify-center pb-[4.5px] pt-[3.5px] relative rounded-[9999px] shrink-0 size-[24px]" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[12px] text-center text-white whitespace-nowrap">
        <p className="leading-[16px]">14</p>
      </div>
    </div>
  );
}

function Container203() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[10px] whitespace-nowrap">
        <p className="leading-[15px]">Hôm nay</p>
      </div>
    </div>
  );
}

function Container202() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <Background6 />
        <Container203 />
      </div>
    </div>
  );
}

function Container205() {
  return (
    <div className="content-stretch flex flex-col items-start pb-[0.75px] relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[11px] text-white w-full">
        <p className="leading-[13.75px]">TS. Lưu Văn Tường</p>
      </div>
    </div>
  );
}

function Background7() {
  return (
    <div className="bg-[#2563eb] relative rounded-[8px] shrink-0 w-full" data-name="Background">
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[6px] relative size-full">
        <Container205 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#dbeafe] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 1 (TRƯỞNG CA)</p>
        </div>
      </div>
    </div>
  );
}

function Container206() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start pb-[0.75px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1e40af] text-[11px] w-full">
          <p className="leading-[13.75px]">Ths.BS Vũ Lê Phương</p>
        </div>
      </div>
    </div>
  );
}

function BackgroundBorder25() {
  return (
    <div className="bg-white relative rounded-[8px] shrink-0 w-full" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#93c5fd] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="content-stretch flex flex-col gap-[0.5px] items-start p-[7px] relative size-full">
        <Container206 />
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
          <p className="leading-[11.25px]">BÁC SĨ CỌC 2</p>
        </div>
      </div>
    </div>
  );
}

function Container204() {
  return (
    <div className="relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[6px] items-start relative size-full">
        <Background7 />
        <BackgroundBorder25 />
      </div>
    </div>
  );
}

function ActiveBadgeTag() {
  return (
    <div className="absolute bg-[#2563eb] drop-shadow-[0px_1px_1px_rgba(0,0,0,0.05)] right-[8.01px] rounded-[4px] top-[-9px]" data-name="Active Badge Tag">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start px-[6px] py-[2px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[10px] text-white whitespace-nowrap">
          <p className="leading-[15px]">Đang xem</p>
        </div>
      </div>
    </div>
  );
}

function Component149Th2DangChnActiveNhMockupnh() {
  return (
    <div className="bg-[rgba(239,246,255,0.6)] col-1 justify-self-stretch min-h-[128px] relative row-3 self-start shrink-0" data-name="14/9 (Thứ 2 - ĐANG CHỌN / ACTIVE NHƯ MOCKUP ẢNH 3)">
      <div aria-hidden className="absolute border-[#e2e8f0] border-l border-solid border-t inset-0 pointer-events-none" />
      <div className="content-stretch flex flex-col gap-[6px] items-start min-h-[inherit] pb-[18.75px] pl-[9px] pr-[8px] pt-[9px] relative size-full">
        <div className="absolute inset-[0_0.01px_0.5px_0] pointer-events-none" data-name="14/9 (Thứ 2 - ĐANG CHỌN / ACTIVE NHƯ MOCKUP ẢNH 3):shadow">
          <div aria-hidden className="absolute bg-[rgba(255,255,255,0)] bg-clip-padding border-0 border-[transparent] border-solid inset-0" />
          <div className="absolute inset-0 rounded-[inherit] shadow-[inset_0px_0px_0px_0px_white,inset_0px_0px_0px_2px_#2563eb]" />
        </div>
        <Container202 />
        <Container204 />
        <ActiveBadgeTag />
      </div>
    </div>
  );
}

function CalendarBody5WeeksGridSeptember2026StartsOnTuesdaySept() {
  return (
    <div className="bg-[#e2e8f0] relative shrink-0 w-full" data-name="Calendar Body: 5 Weeks Grid (September 2026 starts on Tuesday, Sept 1)">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid grid grid-cols-[repeat(7,minmax(0,1fr))] grid-rows-[_____141.75px_144.75px_144.75px_141.75px_128px] relative size-full">
        <Component318ThangTrc />
        <Component19Th />
        <Component29Th4QucKhanh />
        <Component39Th5BtDuTun1TheonhGc />
        <Component49Th />
        <Component59Th />
        <Component69ChNht />
        <Component79Th />
        <Component89Th />
        <Component99Th />
        <Component109Th />
        <Component119Th />
        <Component129Th />
        <Component139ChNht />
        <Component159Th />
        <Component169Th />
        <Component179Th />
        <Component189Th />
        <Component199Th />
        <Component209ChNht />
        <Component219Th />
        <Component229Th />
        <Component239Th />
        <Component249Th />
        <Component259Th />
        <Component269Th />
        <Component279ChNht />
        <Component289Th />
        <Component299Th />
        <Component309Th4NgayCuiThang />
        <Component110ThangSau />
        <Component210ThangSau />
        <Component310ThangSau />
        <Component410ThangSau />
        <Component149Th2DangChnActiveNhMockupnh />
      </div>
    </div>
  );
}

function Container208() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Chú thích phân bổ kíp trực:</p>
      </div>
    </div>
  );
}

function Container210() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Bác sĩ Cọc 1 (Trưởng ca / Giảng viên chính)</p>
      </div>
    </div>
  );
}

function Container209() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0" data-name="Container">
      <div className="bg-[#2563eb] relative rounded-[4px] shrink-0 size-[12px]" data-name="Background" />
      <Container210 />
    </div>
  );
}

function Container212() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Bác sĩ Cọc 2 (Bác sĩ nội trú / Trợ lý khám)</p>
      </div>
    </div>
  );
}

function Container211() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0" data-name="Container">
      <div className="bg-[#059669] relative rounded-[4px] shrink-0 size-[12px]" data-name="Background" />
      <Container212 />
    </div>
  );
}

function Container214() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Ca Thứ 7 (8h00 - 17h00)</p>
      </div>
    </div>
  );
}

function Container213() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0" data-name="Container">
      <div className="bg-[#fbbf24] relative rounded-[4px] shrink-0 size-[12px]" data-name="Background" />
      <Container214 />
    </div>
  );
}

function Container207() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[24px] items-center relative size-full">
        <Container208 />
        <Container209 />
        <Container211 />
        <Container213 />
      </div>
    </div>
  );
}

function Container215() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col items-start relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Italic',sans-serif] font-normal italic justify-center leading-[0] relative shrink-0 text-[#64748b] text-[12px] whitespace-nowrap">
          <p className="leading-[16px]">* Nhấp đúp vào ô bất kỳ để gán đổi bác sĩ hoặc chỉnh giờ trực tăng cường</p>
        </div>
      </div>
    </div>
  );
}

function CalendarTableFooterLegend() {
  return (
    <div className="bg-[#f8fafc] relative shrink-0 w-full" data-name="Calendar Table Footer / Legend">
      <div aria-hidden className="absolute border-[#e2e8f0] border-solid border-t inset-0 pointer-events-none" />
      <div className="flex flex-col justify-center size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex flex-col gap-[16px] items-start justify-center pb-[12px] pt-[13px] px-[12px] relative size-full">
          <Container207 />
          <Container215 />
        </div>
      </div>
    </div>
  );
}

function MainCalendarSection() {
  return (
    <div className="bg-white relative rounded-[16px] shrink-0 w-full" data-name="MainCalendarSection">
      <div className="content-stretch flex flex-col items-start overflow-clip p-px relative rounded-[inherit] size-full">
        <CalendarColumnHeadersTh2ChNht />
        <CalendarBody5WeeksGridSeptember2026StartsOnTuesdaySept />
        <CalendarTableFooterLegend />
      </div>
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[16px] shadow-[0px_1px_2px_0px_rgba(0,0,0,0.05)]" />
    </div>
  );
}

function Container217() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[18px] text-white whitespace-nowrap">
        <p className="leading-[18px]">14</p>
      </div>
    </div>
  );
}

function Container218() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#bfdbfe] text-[9px] tracking-[0.45px] uppercase whitespace-nowrap">
        <p className="leading-[13.5px]">THỨ HAI</p>
      </div>
    </div>
  );
}

function Background8() {
  return (
    <div className="bg-[#2563eb] content-stretch flex flex-col items-center justify-center relative rounded-[12px] shrink-0 size-[48px]" data-name="Background">
      <Container217 />
      <Container218 />
    </div>
  );
}

function Heading2() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Heading 3">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#0f172a] text-[18px] whitespace-nowrap">
        <p className="leading-[28px]">Chi tiết phân bổ ca trực: Thứ Hai, ngày 14 Tháng 9, 2026</p>
      </div>
    </div>
  );
}

function Background9() {
  return (
    <div className="bg-[#dbeafe] content-stretch flex flex-col items-start px-[8px] py-[2px] relative rounded-[9999px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#1e40af] text-[11px] whitespace-nowrap">
        <p className="leading-[16.5px]">Ca hiện hành</p>
      </div>
    </div>
  );
}

function Container220() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0 w-full" data-name="Container">
      <Heading2 />
      <Background9 />
    </div>
  );
}

function Container221() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Phòng khám Răng Hàm Mặt - Nhà G6 • Thời gian trực: 08h00 - 20h00 (12 tiếng)</p>
      </div>
    </div>
  );
}

function Container219() {
  return (
    <div className="content-stretch flex flex-col gap-[2px] items-start relative shrink-0" data-name="Container">
      <Container220 />
      <Container221 />
    </div>
  );
}

function Container216() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[12px] items-center relative size-full">
        <Background8 />
        <Container219 />
      </div>
    </div>
  );
}

function Button6() {
  return (
    <div className="bg-[#f1f5f9] content-stretch flex flex-col items-center justify-center px-[15px] py-[7px] relative rounded-[8px] shrink-0" data-name="Button">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Đổi ca trực</p>
      </div>
    </div>
  );
}

function Button7() {
  return (
    <div className="bg-[#f1f5f9] content-stretch flex flex-col items-center justify-center px-[15px] py-[7px] relative rounded-[8px] shrink-0" data-name="Button">
      <div aria-hidden className="absolute border border-[#e2e8f0] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">+ Bác sĩ tăng cường</p>
      </div>
    </div>
  );
}

function Button8() {
  return (
    <div className="bg-[#eff6ff] content-stretch flex flex-col items-center justify-center px-[15px] py-[7px] relative rounded-[8px] shrink-0" data-name="Button">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Gửi thông báo Zalo / SMS</p>
      </div>
    </div>
  );
}

function Container222() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[8px] items-center relative size-full">
        <Button6 />
        <Button7 />
        <Button8 />
      </div>
    </div>
  );
}

function HorizontalBorder() {
  return (
    <div className="relative shrink-0 w-full" data-name="HorizontalBorder">
      <div aria-hidden className="absolute border-[#f1f5f9] border-b border-solid inset-0 pointer-events-none" />
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between pb-[17px] relative size-full">
        <Container216 />
        <Container222 />
      </div>
    </div>
  );
}

function BackgroundShadow() {
  return (
    <div className="bg-[#2563eb] content-stretch drop-shadow-[0px_1px_1px_rgba(0,0,0,0.05)] flex items-center justify-center pb-[12.5px] pt-[11.5px] relative rounded-[9999px] shrink-0 size-[44px]" data-name="Background+Shadow">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[14px] text-center text-white whitespace-nowrap">
        <p className="leading-[20px]">LT</p>
      </div>
    </div>
  );
}

function Background10() {
  return (
    <div className="bg-[#2563eb] content-stretch flex flex-col items-start px-[8px] py-[2px] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[12px] text-white tracking-[0.3px] uppercase whitespace-nowrap">
        <p className="leading-[16px]">CỌC 1</p>
      </div>
    </div>
  );
}

function Container226() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Trưởng kíp trực lâm sàng</p>
      </div>
    </div>
  );
}

function Container225() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0 w-full" data-name="Container">
      <Background10 />
      <Container226 />
    </div>
  );
}

function Heading3() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Heading 4">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#0f172a] text-[16px] whitespace-nowrap">
        <p className="leading-[24px]">TS. Lưu Văn Tường</p>
      </div>
    </div>
  );
}

function Container227() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Giảng viên / Bác sĩ Răng Hàm Mặt cao cấp</p>
      </div>
    </div>
  );
}

function Container229() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">⏱️ 08:00 — 20:00</p>
      </div>
    </div>
  );
}

function Container230() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">🏥 Phòng khám RHM 101</p>
      </div>
    </div>
  );
}

function Container231() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">📞 Nội bộ: 104</p>
      </div>
    </div>
  );
}

function Container228() {
  return (
    <div className="content-stretch flex gap-[16px] items-center pt-[4px] relative shrink-0 w-full" data-name="Container">
      <Container229 />
      <Container230 />
      <Container231 />
    </div>
  );
}

function Container224() {
  return (
    <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0" data-name="Container">
      <Container225 />
      <Heading3 />
      <Container227 />
      <Container228 />
    </div>
  );
}

function Container223() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[14px] items-start relative size-full">
        <BackgroundShadow />
        <Container224 />
      </div>
    </div>
  );
}

function Background11() {
  return (
    <div className="bg-[#d1fae5] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center px-[8px] py-[4px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] whitespace-nowrap">
          <p className="leading-[16.5px]">✓ Đã xác nhận</p>
        </div>
      </div>
    </div>
  );
}

function DoctorCc1Card() {
  return (
    <div className="bg-[rgba(239,246,255,0.5)] flex-[1_0_0] min-w-px relative rounded-[12px]" data-name="Doctor Cọc 1 Card">
      <div aria-hidden className="absolute border border-[rgba(191,219,254,0.8)] border-solid inset-0 pointer-events-none rounded-[12px]" />
      <div className="content-stretch flex items-start justify-between p-[17px] relative size-full">
        <Container223 />
        <Background11 />
      </div>
    </div>
  );
}

function BackgroundShadow1() {
  return (
    <div className="bg-[#059669] content-stretch drop-shadow-[0px_1px_1px_rgba(0,0,0,0.05)] flex items-center justify-center pb-[12.5px] pt-[11.5px] relative rounded-[9999px] shrink-0 size-[44px]" data-name="Background+Shadow">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[14px] text-center text-white whitespace-nowrap">
        <p className="leading-[20px]">VP</p>
      </div>
    </div>
  );
}

function Background12() {
  return (
    <div className="bg-[#047857] content-stretch flex flex-col items-start px-[8px] py-[2px] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[12px] text-white tracking-[0.3px] uppercase whitespace-nowrap">
        <p className="leading-[16px]">CỌC 2</p>
      </div>
    </div>
  );
}

function Container235() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#047857] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">{`Bác sĩ phụ tá & Khám tư vấn Telehealth`}</p>
      </div>
    </div>
  );
}

function Container234() {
  return (
    <div className="content-stretch flex gap-[8px] items-center relative shrink-0 w-full" data-name="Container">
      <Background12 />
      <Container235 />
    </div>
  );
}

function Heading4() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Heading 4">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#0f172a] text-[16px] whitespace-nowrap">
        <p className="leading-[24px]">Ths.BS Vũ Lê Phương</p>
      </div>
    </div>
  );
}

function Container236() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">Bác sĩ chuyên khoa Phẫu thuật trong miệng</p>
      </div>
    </div>
  );
}

function Container238() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">⏱️ 08:00 — 20:00</p>
      </div>
    </div>
  );
}

function Container239() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">🏥 Phòng khám RHM 102</p>
      </div>
    </div>
  );
}

function Container240() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] whitespace-nowrap">
        <p className="leading-[16px]">📞 Nội bộ: 108</p>
      </div>
    </div>
  );
}

function Container237() {
  return (
    <div className="content-stretch flex gap-[16px] items-center pt-[4px] relative shrink-0 w-full" data-name="Container">
      <Container238 />
      <Container239 />
      <Container240 />
    </div>
  );
}

function Container233() {
  return (
    <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0" data-name="Container">
      <Container234 />
      <Heading4 />
      <Container236 />
      <Container237 />
    </div>
  );
}

function Container232() {
  return (
    <div className="relative shrink-0" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[14px] items-start relative size-full">
        <BackgroundShadow1 />
        <Container233 />
      </div>
    </div>
  );
}

function Background13() {
  return (
    <div className="bg-[#d1fae5] relative rounded-[4px] shrink-0" data-name="Background">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center px-[8px] py-[4px] relative size-full">
        <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#065f46] text-[11px] whitespace-nowrap">
          <p className="leading-[16.5px]">✓ Đã xác nhận</p>
        </div>
      </div>
    </div>
  );
}

function DoctorCc2Card() {
  return (
    <div className="bg-[rgba(236,253,245,0.4)] flex-[1_0_0] min-w-px relative rounded-[12px]" data-name="Doctor Cọc 2 Card">
      <div aria-hidden className="absolute border border-[rgba(167,243,208,0.8)] border-solid inset-0 pointer-events-none rounded-[12px]" />
      <div className="content-stretch flex items-start justify-between p-[17px] relative size-full">
        <Container232 />
        <Background13 />
      </div>
    </div>
  );
}

function DetailDoctorsGrid() {
  return (
    <div className="relative shrink-0 w-full" data-name="Detail Doctors Grid">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex gap-[16px] items-start justify-center relative size-full">
        <DoctorCc1Card />
        <DoctorCc2Card />
      </div>
    </div>
  );
}

function SectionWidgetChiTitNgay149DangDcChnTngTMoHinhWorkflownh() {
  return (
    <div className="bg-white relative rounded-[16px] shrink-0 w-full" data-name="Section - Widget chi tiết ngày 14/9 đang được chọn tương tự mô hình workflow ảnh 3">
      <div aria-hidden className="absolute border border-[#bfdbfe] border-solid inset-0 pointer-events-none rounded-[16px]" />
      <div className="content-stretch flex flex-col gap-[20px] items-start p-[25px] relative size-full">
        <div className="absolute bg-[rgba(255,255,255,0)] inset-0 rounded-[16px] shadow-[0px_4px_6px_-1px_rgba(0,0,0,0.1),0px_2px_4px_-2px_rgba(0,0,0,0.1)]" data-name="Section - Widget chi tiết ngày 14/9 đang được chọn tương tự mô hình workflow ảnh 3:shadow" />
        <HorizontalBorder />
        <DetailDoctorsGrid />
      </div>
    </div>
  );
}

function MainContentWrapper() {
  return (
    <div className="absolute content-stretch flex flex-col gap-[24px] items-start left-0 max-w-[1720px] px-[32px] py-[24px] right-0 top-[65px]" data-name="MainContentWrapper">
      <SectionPageHeaderAndFilters />
      <SectionDutyRulesBanner />
      <MainCalendarSection />
      <SectionWidgetChiTitNgay149DangDcChnTngTMoHinhWorkflownh />
    </div>
  );
}

function Container242() {
  return (
    <div className="content-stretch flex flex-col items-center relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Regular',sans-serif] font-normal justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">{`© 2026 Telehealth Clinic System - Bản quyền thuộc Bộ môn & Phòng khám Răng Hàm Mặt Nhà G6.`}</p>
      </div>
    </div>
  );
}

function Link() {
  return (
    <div className="content-stretch flex flex-col items-center relative shrink-0" data-name="Link">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Quy định đổi ca</p>
      </div>
    </div>
  );
}

function Container244() {
  return (
    <div className="content-stretch flex flex-col items-center relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">•</p>
      </div>
    </div>
  );
}

function Link1() {
  return (
    <div className="content-stretch flex flex-col items-center relative shrink-0" data-name="Link">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Hướng dẫn chấm công giảng viên</p>
      </div>
    </div>
  );
}

function Container245() {
  return (
    <div className="content-stretch flex flex-col items-center relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">•</p>
      </div>
    </div>
  );
}

function Link2() {
  return (
    <div className="content-stretch flex flex-col items-center relative shrink-0" data-name="Link">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">Hỗ trợ kỹ thuật: 1900 8198</p>
      </div>
    </div>
  );
}

function Container243() {
  return (
    <div className="content-stretch flex gap-[16px] items-center relative shrink-0" data-name="Container">
      <Link />
      <Container244 />
      <Link1 />
      <Container245 />
      <Link2 />
    </div>
  );
}

function Container241() {
  return (
    <div className="max-w-[1720px] relative shrink-0 w-full" data-name="Container">
      <div className="flex flex-row items-center max-w-[inherit] size-full">
        <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between max-w-[inherit] px-[16px] relative size-full">
          <Container242 />
          <Container243 />
        </div>
      </div>
    </div>
  );
}

function MainFooter() {
  return (
    <div className="bg-white content-stretch flex flex-col items-start pb-[16px] pt-[17px] relative shrink-0 w-full" data-name="MainFooter">
      <div aria-hidden className="absolute border-[#e2e8f0] border-solid border-t inset-0 pointer-events-none" />
      <Container241 />
    </div>
  );
}

function MainFooterMargin() {
  return (
    <div className="absolute content-stretch flex flex-col items-start left-0 pt-[32px] right-0 top-[1588px]" data-name="MainFooter:margin">
      <MainFooter />
    </div>
  );
}

function SvgMedicalCrossHospitalIcon() {
  return (
    <div className="relative shrink-0 size-[24px]" data-name="SVG - Medical Cross / Hospital Icon">
      <svg className="absolute block inset-0 size-full" fill="none" height="24" preserveAspectRatio="none" viewBox="0 0 24 24" width="24">
        <g id="SVG - Medical Cross / Hospital Icon">
          <path d="M12 4V20M20 12H4" id="Vector" stroke="white" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" />
        </g>
      </svg>
    </div>
  );
}

function Background14() {
  return (
    <div className="content-stretch flex h-[40px] items-center justify-center relative rounded-[12px] shrink-0 w-[37.2px]" style={{ backgroundImage: "linear-gradient(47.07717417916343deg, rgb(29, 78, 216) 0%, rgb(59, 130, 246) 100%)" }} data-name="Background">
      <div className="-translate-y-1/2 absolute bg-[rgba(255,255,255,0)] h-[40px] left-0 rounded-[12px] shadow-[0px_4px_6px_-1px_rgba(59,130,246,0.2),0px_2px_4px_-2px_rgba(59,130,246,0.2)] top-1/2 w-[37.2px]" data-name="Overlay+Shadow" />
      <SvgMedicalCrossHospitalIcon />
    </div>
  );
}

function Container249() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[16px] tracking-[-0.45px] whitespace-nowrap">
        <p className="leading-[24px]">{`Doctor & Admin`}</p>
      </div>
    </div>
  );
}

function Container248() {
  return (
    <div className="content-stretch flex gap-[6.01px] items-center mb-[-4px] relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#0f172a] text-[18px] tracking-[-0.45px] whitespace-nowrap">
        <p className="leading-[28px]">Telehealth</p>
      </div>
      <Container249 />
    </div>
  );
}

function Container250() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#94a3b8] text-[10px] tracking-[0.5px] uppercase whitespace-nowrap">
        <p className="leading-[15px] mb-0">HỆ THỐNG PHÂN TRỰC BV RĂNG HÀM</p>
        <p className="leading-[15px]">MẶT</p>
      </div>
    </div>
  );
}

function Container247() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <Container248 />
      <Container250 />
    </div>
  );
}

function LogoBrandName() {
  return (
    <div className="content-stretch flex gap-[10px] items-center relative shrink-0" data-name="Logo & Brand Name">
      <Background14 />
      <Container247 />
    </div>
  );
}

function Svg10() {
  return (
    <div className="h-[16px] relative shrink-0 w-[14.58px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 14.58 16" width="14.58">
        <g id="SVG">
          <path d={svgPaths.p22dae180} id="Vector" stroke="#94A3B8" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.215" />
        </g>
      </svg>
    </div>
  );
}

function Link3() {
  return (
    <div className="content-stretch flex gap-[8px] items-center pl-[14px] pr-[34.09px] py-[8px] relative rounded-[8px] shrink-0" data-name="Link">
      <Svg10 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[14px] whitespace-nowrap">
        <p className="leading-[20px] mb-0">Tất cả lịch</p>
        <p className="leading-[20px]">hẹn</p>
      </div>
    </div>
  );
}

function Svg11() {
  return (
    <div className="h-[16px] relative shrink-0 w-[14.59px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 14.59 16" width="14.59">
        <g id="SVG">
          <path d={svgPaths.p26a36cc0} id="Vector" stroke="#2563EB" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.21583" />
        </g>
      </svg>
    </div>
  );
}

function Link4() {
  return (
    <div className="bg-[rgba(239,246,255,0.8)] content-stretch flex gap-[8px] items-center pl-[15px] pr-[19.08px] py-[9px] relative rounded-[8px] shrink-0" data-name="Link">
      <div aria-hidden className="absolute border border-[rgba(219,234,254,0.6)] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <Svg11 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#2563eb] text-[14px] whitespace-nowrap">
        <p className="leading-[20px] mb-0">Quản lý lịch bác</p>
        <p className="leading-[20px]">sĩ</p>
      </div>
    </div>
  );
}

function Svg12() {
  return (
    <div className="h-[16px] relative shrink-0 w-[14.59px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 14.59 16" width="14.59">
        <g clipPath="url(#clip0_0_6)" id="SVG">
          <path d={svgPaths.p3b952e00} id="Vector" stroke="#94A3B8" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.21583" />
        </g>
        <defs>
          <clipPath id="clip0_0_6">
            <rect fill="white" height="16" width="14.59" />
          </clipPath>
        </defs>
      </svg>
    </div>
  );
}

function Link5() {
  return (
    <div className="content-stretch flex gap-[8px] items-center pl-[14px] pr-[18.72px] py-[8px] relative rounded-[8px] shrink-0" data-name="Link">
      <Svg12 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[14px] whitespace-nowrap">
        <p className="leading-[20px] mb-0">Danh sách bác</p>
        <p className="leading-[20px]">sĩ</p>
      </div>
    </div>
  );
}

function Svg13() {
  return (
    <div className="h-[16px] relative shrink-0 w-[14.58px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="16" preserveAspectRatio="none" viewBox="0 0 14.58 16" width="14.58">
        <g id="SVG">
          <path d={svgPaths.p399ef800} id="Vector" stroke="#94A3B8" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.215" />
        </g>
      </svg>
    </div>
  );
}

function Link6() {
  return (
    <div className="content-stretch flex gap-[8px] items-center pl-[14px] pr-[35.57px] py-[8px] relative rounded-[8px] shrink-0" data-name="Link">
      <Svg13 />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#475569] text-[14px] whitespace-nowrap">
        <p className="leading-[20px] mb-0">Báo cáo ca</p>
        <p className="leading-[20px]">trực</p>
      </div>
    </div>
  );
}

function MainNavTabs() {
  return (
    <div className="content-stretch flex gap-[4px] items-center relative shrink-0" data-name="Main Nav Tabs">
      <Link3 />
      <Link4 />
      <Link5 />
      <Link6 />
    </div>
  );
}

function LeftBrandLogoNavigationLinks() {
  return (
    <div className="content-stretch flex gap-[32px] items-center relative shrink-0" data-name="Left: Brand Logo & Navigation Links">
      <LogoBrandName />
      <MainNavTabs />
    </div>
  );
}

function Svg14() {
  return (
    <div className="relative shrink-0 size-[20px]" data-name="SVG">
      <svg className="absolute block inset-0 size-full" fill="none" height="20" preserveAspectRatio="none" viewBox="0 0 20 20" width="20">
        <g id="SVG">
          <path d={svgPaths.p1c877100} id="Vector" stroke="#94A3B8" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.66667" />
        </g>
      </svg>
    </div>
  );
}

function Background15() {
  return (
    <div className="absolute bg-[#10b981] content-stretch flex flex-col items-end right-[6px] rounded-[9999px] size-[8px] top-[6px]" data-name="Background">
      <div className="bg-[rgba(255,255,255,0)] relative rounded-[9999px] shadow-[0px_0px_0px_2px_white] shrink-0 size-[8px]" data-name="Overlay+Shadow" />
    </div>
  );
}

function ButtonNotificationBell() {
  return (
    <div className="content-stretch flex flex-col items-start p-[8px] relative rounded-[9999px] shrink-0" data-name="Button - Notification Bell">
      <Svg14 />
      <Background15 />
    </div>
  );
}

function BackgroundBorder26() {
  return (
    <div className="bg-[#dbeafe] content-stretch flex h-[36px] items-center justify-center pb-[10.5px] pt-[9.5px] px-px relative rounded-[9999px] shrink-0 w-[28.19px]" data-name="Background+Border">
      <div aria-hidden className="absolute border border-[#93c5fd] border-solid inset-0 pointer-events-none rounded-[9999px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Bold',sans-serif] font-bold justify-center leading-[0] not-italic relative shrink-0 text-[#1d4ed8] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px]">LT</p>
      </div>
    </div>
  );
}

function Container252() {
  return (
    <div className="content-stretch flex flex-col items-end relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Inter:Semi_Bold',sans-serif] font-semibold justify-center leading-[0] not-italic relative shrink-0 text-[#0f172a] text-[12px] text-right whitespace-nowrap">
        <p className="leading-[15px]">LÊ TÂN</p>
      </div>
    </div>
  );
}

function Container253() {
  return (
    <div className="content-stretch flex flex-col items-end relative shrink-0 w-full" data-name="Container">
      <div className="[word-break:break-word] flex flex-col font-['Liberation_Mono:Regular',sans-serif] justify-center leading-[0] not-italic relative shrink-0 text-[#64748b] text-[11px] text-right whitespace-nowrap">
        <p className="leading-[16.5px]">letan@clinic.com</p>
      </div>
    </div>
  );
}

function Container251() {
  return (
    <div className="content-stretch flex flex-col items-start relative shrink-0" data-name="Container">
      <Container252 />
      <Container253 />
    </div>
  );
}

function Button9() {
  return (
    <div className="content-stretch flex flex-col items-center justify-center pl-[20.28px] pr-[20.3px] py-[7px] relative rounded-[8px] shrink-0" data-name="Button">
      <div aria-hidden className="absolute border border-[#cbd5e1] border-solid inset-0 pointer-events-none rounded-[8px]" />
      <div className="[word-break:break-word] flex flex-col font-['Inter:Medium',sans-serif] font-medium justify-center leading-[0] not-italic relative shrink-0 text-[#334155] text-[12px] text-center whitespace-nowrap">
        <p className="leading-[16px] mb-0">Đăng</p>
        <p className="leading-[16px]">xuất</p>
      </div>
    </div>
  );
}

function ButtonMargin() {
  return (
    <div className="content-stretch flex flex-col items-start pl-[8px] relative shrink-0" data-name="Button:margin">
      <Button9 />
    </div>
  );
}

function AccountInfo() {
  return (
    <div className="content-stretch flex gap-[12px] items-center relative shrink-0" data-name="Account info">
      <BackgroundBorder26 />
      <Container251 />
      <ButtonMargin />
    </div>
  );
}

function RightUserProfileLogout() {
  return (
    <div className="content-stretch flex gap-[16px] items-center relative shrink-0" data-name="Right: User Profile & Logout">
      <ButtonNotificationBell />
      <div className="bg-[#e2e8f0] h-[28px] relative shrink-0 w-[0.92px]" data-name="Divider" />
      <AccountInfo />
    </div>
  );
}

function Container246() {
  return (
    <div className="h-[64px] relative shrink-0 w-full" data-name="Container">
      <div className="bg-clip-padding border-0 border-[transparent] border-solid content-stretch flex items-center justify-between relative size-full">
        <LeftBrandLogoNavigationLinks />
        <RightUserProfileLogout />
      </div>
    </div>
  );
}

function MainHeader() {
  return (
    <div className="absolute bg-white content-stretch drop-shadow-[0px_1px_1px_rgba(0,0,0,0.05)] flex flex-col items-start left-0 pb-px px-[32px] right-0 top-0" data-name="MainHeader">
      <div aria-hidden className="absolute border-[#e2e8f0] border-b border-solid inset-0 pointer-events-none" />
      <Container246 />
    </div>
  );
}

export default function HtmlBody() {
  return (
    <div className="relative size-full" style={{ backgroundImage: "linear-gradient(90deg, rgb(248, 250, 252) 0%, rgb(248, 250, 252) 100%), linear-gradient(90deg, rgb(255, 255, 255) 0%, rgb(255, 255, 255) 100%)" }} data-name="Html → Body">
      <MainContentWrapper />
      <MainFooterMargin />
      <MainHeader />
    </div>
  );
}