/** Presentation shape, structurally compatible with the generated report API type. */
export interface ReportSnapshot {
  recordId: string;
  patientInfo: { fullName: string; patientId: string; dateOfBirth?: string | null;
    gender?: string | null; phoneNumber?: string | null; address?: string | null };
  aiRecord?: { dentalCaseId?: number | null; annotatedUrl?: string | null;
    clinicalCaption?: string | null; meta?: Record<string, unknown> | null } | null;
  appointmentReason?: string | null;
  appointmentId?: string | null;
  scheduledAt?: string | null;
  reportDate?: string | null;
  doctorConclusion: string;
  prescription?: string | null;
  doctorName?: string | null;
}
export interface ReportSource { version: string; snapshot: ReportSnapshot; ready: boolean; error?: string | null }

/** Export at physical A4 dimensions, independently of the preview viewport. */
export function paginateConsultationReport(source: HTMLElement): HTMLElement[] {
  const host = source.parentElement;
  if (!host) throw new Error("Không tìm thấy nội dung phiếu.");
  const pages: HTMLElement[] = [];
  function newPage() {
    const page = source.cloneNode(false) as HTMLElement;
    page.removeAttribute("id");
    page.style.cssText = source.style.cssText;
    page.style.height = "297mm";
    page.style.minHeight = "297mm";
    page.style.transform = "none";
    page.style.position = "relative";
    page.dataset.reportPage = "true";
    host!.append(page);
    pages.push(page);
    return page;
  }
  let page = newPage();
  function fits() {
    const last = page.lastElementChild;
    if (!last) return true;
    return last.getBoundingClientRect().bottom <= page.getBoundingClientRect().bottom
      - parseFloat(getComputedStyle(page).paddingBottom) + 0.5;
  }
  function appendText(block: HTMLElement) {
    let remaining = block.textContent || "";
    while (remaining) {
      const part = block.cloneNode(false) as HTMLElement;
      page.append(part);
      part.textContent = remaining;
      if (fits()) return;
      const breaks = Array.from(remaining.matchAll(/\s+/g), match => match.index! + match[0].length);
      breaks.push(remaining.length);
      let low = 0, high = breaks.length - 1, accepted = 0;
      while (low <= high) {
        const mid = (low + high) >>> 1;
        part.textContent = remaining.slice(0, breaks[mid]);
        if (fits()) { accepted = breaks[mid]; low = mid + 1; }
        else high = mid - 1;
      }
      // A very long unbroken token must also fit without clipping or shrinking.
      if (!accepted) {
        low = 1; high = remaining.length;
        while (low <= high) {
          const mid = (low + high) >>> 1;
          part.textContent = remaining.slice(0, mid);
          if (fits()) { accepted = mid; low = mid + 1; } else high = mid - 1;
        }
      }
      let carry: HTMLElement | null = null;
      if (accepted) {
        part.textContent = remaining.slice(0, accepted);
        remaining = remaining.slice(accepted);
      } else {
        part.remove();
        const heading = page.lastElementChild as HTMLElement | null;
        if (heading?.dataset.reportHeading) { carry = heading; heading.remove(); }
      }
      if (!accepted && !page.children.length) throw new Error("Nội dung phiếu không vừa khổ A4.");
      page = newPage();
      if (carry) page.append(carry);
    }
  }
  for (const original of Array.from(source.children)) {
    const block = original.cloneNode(true) as HTMLElement;
    page.append(block);
    if (fits()) continue;
    block.remove();
    const pageStyle = getComputedStyle(page);
    const capacity = page.clientHeight - parseFloat(pageStyle.paddingTop) - parseFloat(pageStyle.paddingBottom);
    // Split a paragraph longer than a page into the space already available,
    // rather than abandoning the remainder of the current page.
    if (block.dataset.reportText && original.getBoundingClientRect().height > capacity) {
      appendText(block);
      continue;
    }
    // Keep a section heading with the first following block.
    const heading = page.lastElementChild as HTMLElement | null;
    const carry = heading?.dataset.reportHeading ? heading : null;
    if (carry) carry.remove();
    if (page.children.length) page = newPage();
    if (carry) page.append(carry);
    page.append(block);
    if (fits()) continue;
    block.remove();
    if (block.dataset.reportText) appendText(block);
    else throw new Error("Một khối nội dung vượt khổ A4. Vui lòng kiểm tra ảnh và thông tin phiếu.");
  }
  pages.forEach((sheet, index) => {
    const number = document.createElement("span");
    number.textContent = `Trang ${index + 1} / ${pages.length}`;
    number.style.cssText = "position:absolute;right:14mm;bottom:6mm;font-size:12px;color:var(--text-color-secondary)";
    sheet.append(number);
  });
  return pages;
}
