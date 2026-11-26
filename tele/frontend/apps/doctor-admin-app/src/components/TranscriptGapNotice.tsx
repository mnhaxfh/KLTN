import { Message } from "@app/ui";
import type { TranscriptGapOut } from "@app/api-client";
import { transcriptGapText } from "../lib/transcriptTime";

export default function TranscriptGapNotice({ gaps }: { gaps: readonly TranscriptGapOut[] }) {
  if (!gaps.length) return null;
  return <div className="space-y-2 p-3" aria-label="Khoảng transcript có thể thiếu">
    {gaps.map(gap => <Message key={gap.event_id} severity="warn" text={transcriptGapText(gap)} />)}
  </div>;
}
