import { ConsultationReportDocument } from "../ConsultationReportDocument";
import type { ReportSnapshot } from "../consultationReport";
import type { ReactNode } from "react";

/** Supply an authorized snapshot; this example invents no clinical content. */
export function ConsultationReportExample({ snapshot, image }: { snapshot: ReportSnapshot; image?: ReactNode }) {
  return <ConsultationReportDocument snapshot={snapshot} image={image} />;
}
