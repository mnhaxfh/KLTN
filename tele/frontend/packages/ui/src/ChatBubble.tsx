// packages/ui/src/ChatBubble.tsx
// Redesigned theo DESIGN.md — chỉ dùng design token, không dùng bg-blue-600 thô.
// User: bg-primary text-primary-foreground (bên phải)
// Assistant: bg-muted text-foreground (bên trái)
import * as React from "react";
import { cn } from "./utils";
import { AuthenticatedImage } from "./AuthenticatedImage";

export interface ChatBubbleProps {
  role: "user" | "assistant";
  content: string;
  attachments?: { file_url: string; file_type: string }[];
  apiBaseUrl: string;
  /** Tên người gửi hiển thị trên đầu bubble (tuỳ chọn) */
  senderName?: string;
  /** Thời gian gửi (tuỳ chọn) */
  timestamp?: string;
  /** Trạng thái tin nhắn đang gửi */
  pending?: boolean;
}

const ChatBubble = React.forwardRef<HTMLDivElement, ChatBubbleProps>(
  (
    {
      role,
      content,
      attachments = [],
      apiBaseUrl,
      senderName,
      timestamp,
      pending,
    },
    ref
  ) => {
    const isUser = role === "user";

    return (
      <div
        ref={ref}
        className={cn(
          "flex w-full gap-2",
          isUser ? "justify-end" : "justify-start"
        )}
      >
        {/* Avatar placeholder — chỉ hiện cho assistant */}
        {!isUser && (
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center",
              "rounded-full bg-primary-soft text-primary text-xs font-semibold select-none"
            )}
          >
            AI
          </span>
        )}

        <div className={cn("flex flex-col gap-1", isUser ? "items-end" : "items-start")}>
          {senderName && (
            <span className="text-xs text-muted-foreground px-1">{senderName}</span>
          )}

          <div
            className={cn(
              // Bubble — DESIGN.md §5: bo --radius, không shadow nặng
              "max-w-[75%] rounded-[var(--radius)] px-4 py-2.5 text-sm",
              "leading-relaxed break-words",
              isUser
                ? // Người dùng — nền primary
                  "bg-primary text-primary-foreground rounded-br-sm"
                : // AI — nền muted
                  "bg-muted text-foreground rounded-bl-sm"
            )}
          >
            {content && (
              <p className="whitespace-pre-wrap m-0">{content}</p>
            )}

            {attachments.map((a, i) =>
              a.file_type.startsWith("image/") ? (
                <AuthenticatedImage
                  key={i}
                  apiBaseUrl={apiBaseUrl}
                  src={a.file_url}
                  alt="attachment"
                  className="mt-2 rounded-[var(--radius-sm)] max-w-full"
                />
              ) : (
                <a
                  key={i}
                  href={a.file_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 block text-xs underline underline-offset-2 opacity-80"
                >
                  Tệp đính kèm
                </a>
              )
            )}
          </div>

          {(timestamp || pending) && (
            <span className="text-[11px] text-muted-foreground px-1">
              {pending ? (
                <span className="italic">Đang gửi…</span>
              ) : (
                timestamp
              )}
            </span>
          )}
        </div>
      </div>
    );
  }
);
ChatBubble.displayName = "ChatBubble";

export { ChatBubble };
