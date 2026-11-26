import type { ReactNode } from 'react';
import { useAuthStore } from '@app/api-client';
import { UIProvider } from './UIProvider';

/** Đặt một lần tại gốc ứng dụng; xóa thông báo/xác nhận khi đổi danh tính. */
export function AuthenticatedUIProvider({ children }: { children: ReactNode }) {
  const user = useAuthStore(state => state.user);
  return <UIProvider resetKey={user ? `${user.id}:${user.role}` : 'anonymous'}>{children}</UIProvider>;
}
