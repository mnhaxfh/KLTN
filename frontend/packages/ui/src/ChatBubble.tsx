// packages/ui/src/ChatBubble.tsx
export function ChatBubble({
  role,
  content,
  attachments = [],
}: {
  role: "user" | "assistant";
  content: string;
  attachments?: { file_url: string; file_type: string }[];
}) {
  const isUser = role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[75%] rounded-2xl p-3 ${
          isUser ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-900"
        }`}
      >
        {content && <p className="whitespace-pre-wrap">{content}</p>}
        {attachments.map((a, i) =>
          a.file_type.startsWith("image/") ? (
            <img key={i} src={a.file_url} alt="attachment" className="mt-2 rounded max-w-full" />
          ) : null
        )}
      </div>
    </div>
  );
}