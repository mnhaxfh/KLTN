import * as React from 'react';
import { Dialog as PrimeDialog } from 'primereact/dialog';
import { Slot } from '@radix-ui/react-slot';
import { Button } from './Button';
import { X } from './DentAiIcons';
import { cn } from './utils';

interface DialogState { open: boolean; setOpen: (value: boolean) => void; titleId: string; descriptionId: string; modal: boolean }
const Context = React.createContext<DialogState | null>(null);
function useDialog() { const value = React.useContext(Context); if (!value) throw new Error('Component phải nằm trong Dialog.'); return value; }
export interface DialogProps { children: React.ReactNode; open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean) => void; modal?: boolean }
function Dialog({ children, open, defaultOpen = false, onOpenChange, modal = true }: DialogProps) {
  const [internal, setInternal] = React.useState(defaultOpen);
  const id = React.useId();
  const setOpen = (value: boolean) => { if (open === undefined) setInternal(value); onOpenChange?.(value); };
  return <Context.Provider value={{ open: open ?? internal, setOpen, titleId: `${id}-title`, descriptionId: `${id}-description`, modal }}>{children}</Context.Provider>;
}
type ActionProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean };
const DialogTrigger = React.forwardRef<HTMLButtonElement, ActionProps>(function DialogTrigger({ asChild, onClick, ...props }, ref) {
  const dialog = useDialog();
  const Comp = asChild ? Slot : 'button';
  return <Comp {...props} ref={ref} type="button" aria-haspopup="dialog" aria-expanded={dialog.open} onClick={event => { onClick?.(event); if (!event.defaultPrevented) dialog.setOpen(true); }} />;
});
const DialogClose = React.forwardRef<HTMLButtonElement, ActionProps>(function DialogClose({ asChild, onClick, ...props }, ref) {
  const dialog = useDialog();
  const Comp = asChild ? Slot : 'button';
  return <Comp {...props} ref={ref} type="button" onClick={event => { onClick?.(event); if (!event.defaultPrevented) dialog.setOpen(false); }} />;
});
interface ContentProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onClick'> { hideClose?: boolean; closeOnEscape?: boolean; dismissableMask?: boolean }
const DialogContent = React.forwardRef<HTMLDivElement, ContentProps>(function DialogContent({ className, children, hideClose, closeOnEscape = true, dismissableMask = true, ...props }, ref) {
  const dialog = useDialog();
  const prime = React.useRef<PrimeDialog>(null);
  const setRef = React.useCallback((element: HTMLDivElement | null) => { if (typeof ref === 'function') ref(element); else if (ref) ref.current = element; }, [ref]);
  React.useLayoutEffect(() => { setRef(dialog.open ? prime.current?.getElement() ?? null : null); return () => setRef(null); }, [dialog.open, setRef]);
  return <PrimeDialog {...props} ref={prime} visible={dialog.open} onShow={() => setRef(prime.current?.getElement() ?? null)} onHide={() => { setRef(null); dialog.setOpen(false); }} modal={dialog.modal} blockScroll={dialog.modal}
    showHeader={false} draggable={false} resizable={false} closeOnEscape={closeOnEscape} dismissableMask={dismissableMask}
    aria-labelledby={props['aria-label'] ? undefined : props['aria-labelledby'] ?? dialog.titleId}
    aria-describedby={props['aria-describedby'] ?? dialog.descriptionId}
    className={cn('tele-dialog w-[calc(100%-2rem)] max-w-md', className)}>
    {children}
    {!hideClose && <Button type="button" variant="ghost" size="icon-sm" className="absolute right-3 top-3" aria-label="Đóng" onClick={() => dialog.setOpen(false)}><X className="size-4" aria-hidden="true" /></Button>}
  </PrimeDialog>;
});
const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn('mb-4 flex flex-col gap-1 pr-8', className)} {...props} />;
const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />;
const DialogTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(function DialogTitle({ className, id, ...props }, ref) {
  const dialog = useDialog(); return <h2 {...props} ref={ref} id={id ?? dialog.titleId} className={cn('text-base font-semibold text-foreground', className)} />;
});
const DialogDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(function DialogDescription({ className, id, ...props }, ref) {
  const dialog = useDialog(); return <p {...props} ref={ref} id={id ?? dialog.descriptionId} className={cn('text-sm text-muted-foreground', className)} />;
});
// PrimeDialog tự quản lý portal và mask; các export cũ giữ tương thích cách ghép.
const DialogPortal = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
const DialogOverlay = () => null;
export { Dialog, DialogTrigger, DialogPortal, DialogOverlay, DialogClose, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription };
