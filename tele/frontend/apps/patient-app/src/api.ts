// apps/patient-app/src/api.ts
import { createApiClient } from "@app/api-client";
export const dentAiLoginUrl = `${(import.meta.env.VITE_DENTAI_WEB_URL || "http://localhost:3001").replace(/\/+$/, "")}/?login=1`;
export const api = createApiClient(import.meta.env.VITE_API_BASE_URL, dentAiLoginUrl, {
  enabled: import.meta.env.VITE_UNIFIED_SESSIONS_ENABLED === 'true', audience: 'patient',
});
