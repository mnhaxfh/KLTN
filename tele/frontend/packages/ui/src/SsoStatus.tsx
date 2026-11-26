import type { ReactNode } from 'react';
import { Message } from 'primereact/message';
import { Button } from './Button';
import { AlertCircle } from './DentAiIcons';

/** Khung chỉ đọc dùng cùng component trạng thái, không chứa dữ liệu tài khoản. */
export function SsoStatus({ error, retryUrl, loadingText, children }: { error?: string; retryUrl: string; loadingText: string; children?: ReactNode }) {
  if (error) return <section className="mx-auto max-w-lg space-y-4 rounded-xl border border-border bg-card p-6 text-center">
    <h2 className="text-lg font-semibold">Chưa mở được trang</h2><Message severity="error" icon={<AlertCircle size={20}/>} text={error} />
    <Button asChild><a href={retryUrl}>Quay lại để thử lại</a></Button>
  </section>;
  return <section aria-busy="true" className="space-y-5"><p role="status" className="text-sm text-muted-foreground">{loadingText}</p><div aria-hidden="true">{children}</div></section>;
}
