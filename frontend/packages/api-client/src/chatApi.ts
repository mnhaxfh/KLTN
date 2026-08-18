// packages/api-client/src/chatApi.ts
import type { AxiosInstance } from "axios";
import type { components } from "@app/types/api";

export type TwinPublicOut = components["schemas"]["TwinPublicOut"];
export type ChatSessionOut = components["schemas"]["ChatSessionOut"];
export type ChatHistoryOut = components["schemas"]["ChatHistoryOut"];
export type ChatMessageOut = components["schemas"]["ChatMessageOut"];
export type MessageAttachmentOut = components["schemas"]["MessageAttachmentOut"];

export function createChatApi(api: AxiosInstance) {
  return {
    listTwins: (specialty?: string): Promise<TwinPublicOut[]> =>
      api.get<TwinPublicOut[]>("/twins", { params: { specialty } }).then((r) => r.data),

    createSession: (twin_id: string): Promise<ChatSessionOut> =>
      api.post<ChatSessionOut>("/ai/chat/session", { twin_id }).then((r) => r.data),

    extractTriage: (sessionId: string) =>
      api.post(`/ai/chat/session/${sessionId}/extract`, {}).then((r) => r.data),

    getHistory: (sessionId: string): Promise<ChatHistoryOut> =>
      api.get<ChatHistoryOut>("/ai/chat/history", { params: { session_id: sessionId } }).then((r) => r.data),

    attachFile: async (messageId: string, file: File): Promise<MessageAttachmentOut> => {
      const form = new FormData();
      form.append("file", file);
      return api
        .post<MessageAttachmentOut>(`/ai/chat/messages/${messageId}/attachments`, form, {
          headers: { "Content-Type": "multipart/form-data" },
        })
        .then((r) => r.data);
    },
  };
}