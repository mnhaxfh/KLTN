// apps/patient-app/src/hooks/useMedicalRecord.ts
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";
import { createMedicalApi } from "@app/api-client";

const medicalApi = createMedicalApi(api);

const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = ["image/jpeg", "image/png"];

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return "Chỉ chấp nhận ảnh JPEG hoặc PNG.";
  if (file.size > MAX_SIZE_BYTES) return "Ảnh vượt quá 10MB.";
  return null;
}

export function useUploadImage() {
  return useMutation({
    mutationFn: ({
      file,
      twinId,
      chatSessionId,
    }: {
      file: File;
      twinId: string;
      chatSessionId?: string;
    }) => medicalApi.uploadImage(file, twinId, chatSessionId),
  });
}