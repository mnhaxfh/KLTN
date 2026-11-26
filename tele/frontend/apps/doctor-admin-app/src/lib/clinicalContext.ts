export interface ClinicalContextAsset {
  asset_id?: string | null;
  kind?: string | null;
  download_ticket_endpoint?: string | null;
  download_url?: string | null;
}
export interface ClinicalContextResponse {
  appointment_id?: string | null;
  patient_external_id?: string | null;
  disclaimer?: string | null;
  ai_result?: {
    case_id?: string | null;
    image_id?: string | null;
    analyzed_at?: string | null;
    summary?: string | null;
    confidence_percent?: number | null;
    assets?: ClinicalContextAsset[] | null;
  } | null;
}
