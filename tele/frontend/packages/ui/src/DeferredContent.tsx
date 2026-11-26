import { Component, Suspense, type ReactNode } from 'react';
import { Message } from 'primereact/message';
import { Button } from './Button';
import { SkeletonCard } from './Skeleton';

class ContentErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (this.state.failed) return <div role="alert" className="space-y-3 p-5">
      <Message severity="error" text="Không tải được giao diện. Có thể kết nối bị gián đoạn hoặc ứng dụng vừa cập nhật." />
      <p className="text-sm text-muted-foreground">Bạn có thể tải lại trang để dùng phiên bản hiện tại. Nội dung chưa lưu trên trang sẽ bị mất.</p>
      <Button type="button" variant="outline" onClick={() => window.location.reload()}>Tải lại trang</Button>
    </div>;
    return this.props.children;
  }
}

/** Giữ header/sidebar khi tải trang; chỉ tải lại khi người dùng chủ động chọn. */
export function DeferredContent({ children, resetKey }: { children: ReactNode; resetKey: string }) {
  return <ContentErrorBoundary key={resetKey}>
    <Suspense fallback={<div role="status" aria-live="polite" aria-busy="true" className="space-y-3 p-5">
      <p className="text-sm text-muted-foreground">Đang tải giao diện…</p><SkeletonCard />
    </div>}>{children}</Suspense>
  </ContentErrorBoundary>;
}
