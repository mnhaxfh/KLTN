import type { ChangeRequest, ChangeProposal, ProposalOption } from "@app/api-client";

export type AdjustmentMode = "doctor" | "time";
export function adjustmentChoices(options: ProposalOption[], mode: AdjustmentMode, currentTime: string, currentDoctor: string) {
  const original = Date.parse(currentTime);
  return options.filter(o => Number.isFinite(Date.parse(o.scheduled_at)) && (mode === "doctor"
    ? Date.parse(o.scheduled_at) === original && o.doctor_id !== currentDoctor
    : Date.parse(o.scheduled_at) !== original));
}

export function canHandleRequest(request: ChangeRequest, actorId: string) {
  return (
    request.is_current &&
    ["open", "in_progress"].includes(request.status) &&
    (!request.received_by_id || request.received_by_id === actorId)
  );
}
export function normalizeContact(value: string | null | undefined) {
  let digits = (value ?? "").replace(/[\s().+-]/g, "");
  if (!/^[0-9]+$/.test(digits)) return "";
  if (digits.startsWith("84")) digits = "0" + digits.slice(2);
  return digits.length >= 9 && digits.length <= 11 ? digits : "";
}
export function phoneDecisionValid(
  profile: string | null | undefined,
  entered: string,
  contacted: boolean,
  note: string,
) {
  const phone = normalizeContact(profile);
  return Boolean(
    phone &&
    phone === normalizeContact(entered) &&
    contacted &&
    note.trim() &&
    note.trim().length <= 1000,
  );
}
export function proposalCanDecide(proposal: ChangeProposal, serverNow: number) {
  return (
    proposal.status === "awaiting_patient" &&
    serverNow <= Date.parse(proposal.expires_at)
  );
}
