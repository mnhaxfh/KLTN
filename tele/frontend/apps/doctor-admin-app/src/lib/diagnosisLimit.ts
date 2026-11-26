// Match the max_length of DiagnoseRequest and the trimmed payload from the call page.
const DIAGNOSIS_LIMIT = 10_000;
export const DIAGNOSIS_LIMIT_MESSAGE = "Kết luận tối đa 10.000 ký tự.";

export function exceedsDiagnosisLimit(text: string): boolean {
  let length = 0;
  for (const _character of text.trim()) {
    length += 1;
    if (length > DIAGNOSIS_LIMIT) return true;
  }
  return false;
}
