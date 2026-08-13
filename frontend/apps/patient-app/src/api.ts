// apps/patient-app/src/api.ts
import { createApiClient } from "@app/api-client";
export const api = createApiClient(import.meta.env.VITE_API_BASE_URL);