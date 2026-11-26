import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PrimeReactProvider, addLocale, locale } from 'primereact/api';
import { Toast, type ToastMessage } from 'primereact/toast';
import { ConfirmDialog } from 'primereact/confirmdialog';
import { UI_LOCALE, VI_LOCALE } from './locale';

addLocale(UI_LOCALE, VI_LOCALE);
locale(UI_LOCALE);
interface Confirmation { message: ReactNode; header?: string; acceptLabel?: string; rejectLabel?: string }
interface Request extends Confirmation { id: number; identity: string }
interface Feedback { identity: string; notify: (message: ToastMessage) => void; confirm: (options: Confirmation) => Promise<boolean> }
const Context = createContext<Feedback | null>(null);
export function useUI() { const value = useContext(Context); if (!value) throw new Error('Component phải nằm trong UIProvider.'); return value; }
export function UIProvider({ children, resetKey = 'anonymous' }: { children: ReactNode; resetKey?: string }) {
  const toast = useRef<Toast>(null);
  const resolver = useRef<{ id: number; resolve: (accepted: boolean) => void } | null>(null);
  const sequence = useRef(0);
  const confirmationFocus = useRef<HTMLElement | null>(null);
  const identity = useRef(resetKey);
  identity.current = resetKey;
  const [request, setRequest] = useState<Request | null>(null);
  const settle = useCallback((accepted: boolean, expectedId?: number) => {
    if (expectedId !== undefined && resolver.current?.id !== expectedId) return;
    resolver.current?.resolve(accepted); resolver.current = null; setRequest(null);
  }, []);
  const confirm = useCallback((options: Confirmation) => {
    if (identity.current !== resetKey) return Promise.resolve(false);
    resolver.current?.resolve(false);
    confirmationFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const id = ++sequence.current;
    return new Promise<boolean>(resolve => { resolver.current = { id, resolve }; setRequest({ ...options, id, identity: resetKey }); });
  }, [resetKey]);
  const notify = useCallback((message: ToastMessage) => { if (identity.current === resetKey) toast.current?.show(message); }, [resetKey]);
  useLayoutEffect(() => {
    const existing = document.body.classList.contains('app-ui');
    document.body.classList.add('app-ui');
    return () => { if (!existing) document.body.classList.remove('app-ui'); };
  }, []);
  useLayoutEffect(() => { confirmationFocus.current = null; toast.current?.clear(); settle(false); return () => { resolver.current?.resolve(false); resolver.current = null; }; }, [resetKey, settle]);
  return <PrimeReactProvider value={{ ripple: true, locale: UI_LOCALE, appendTo: document.body }}>
    <Context.Provider value={{ identity: resetKey, notify, confirm }}>
      <Toast ref={toast} position="top-right" className="max-w-[calc(100vw-2rem)]" />
      <ConfirmDialog key={resetKey} blockScroll defaultFocus="reject" transitionOptions={{ timeout: 150, onExited: () => { const opener = confirmationFocus.current; if (opener?.isConnected && opener.checkVisibility() && !opener.closest('[inert]')) opener.focus({ preventScroll: true }); } }}
        visible={Boolean(request && request.identity === resetKey)} message={request?.message} header={request?.header ?? 'Xác nhận'}
        acceptLabel={request?.acceptLabel ?? 'Đồng ý'} rejectLabel={request?.rejectLabel ?? 'Hủy'}
        accept={() => settle(true, request?.id)} reject={() => settle(false, request?.id)} onHide={() => settle(false, request?.id)} />
      {children}
    </Context.Provider>
  </PrimeReactProvider>;
}
