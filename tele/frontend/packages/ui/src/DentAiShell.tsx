import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode, type KeyboardEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Sidebar } from 'primereact/sidebar';
import { Ripple } from 'primereact/ripple';
import { Tooltip } from 'primereact/tooltip';
import { Button } from './Button';
import { Skeleton } from './Skeleton';
import { ChevronDown, ChevronLeft, ChevronRight, Menu, ShieldPlus, X } from './DentAiIcons';

export interface ShellItem {
  label: string; icon: ComponentType<{ size?: number; className?: string }>;
  to?: string; href?: string; active?: boolean; children?: ShellItem[];
}
function Navigation({ items, compact, close, expand, name }: { items: ShellItem[]; compact: boolean; close: () => void; expand: () => void; name: string }) {
  const [groups, setGroups] = useState<Record<string, boolean>>({});
  const id = useId();
  const classes = 'p-ripple relative mx-2 flex min-h-11 items-center gap-3 overflow-hidden rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';
  function itemLink(item: ShellItem, nested = false) {
    const className = `${classes} ${nested ? 'mx-0 px-3 py-2' : ''} ${item.active ? 'bg-primary-soft text-primary' : ''}`;
    const content = <><item.icon size={nested ? 18 : 20} className="shrink-0" />{!compact && <span className="min-w-0 whitespace-normal text-left">{item.label}</span>}<Ripple /></>;
    const attributes = { 'aria-label': item.label, 'aria-current': item.active ? 'page' as const : undefined, 'data-pr-tooltip': compact ? item.label : undefined, className: `tele-shell-nav-link ${className}` };
    return item.to !== undefined ? <Link key={item.label} {...attributes} to={item.to} onClick={close}>{content}</Link>
      : <a key={item.label} {...attributes} href={item.href} onClick={close}>{content}</a>;
  }
  return <nav aria-label={name} className="flex-1 space-y-0.5 overflow-y-auto py-3">{items.map((item, index) => {
    if (!item.children) return itemLink(item);
    const expanded = !compact && Boolean(groups[item.label]);
    return <div key={item.label}>
      {/* D5: nhóm sidebar có nội dung phức hợp giữ native button với Ripple. */}
      <button type="button" aria-label={item.label} aria-expanded={expanded} aria-controls={`${id}-${index}`} data-pr-tooltip={compact ? item.label : undefined}
        onClick={() => { if (compact) expand(); setGroups(current => ({...current, [item.label]: !current[item.label]})); }} className={`tele-shell-nav-link ${classes} w-[calc(100%-1rem)] text-left`}>
        <item.icon size={20} className="shrink-0" />{!compact && <><span className="min-w-0">{item.label}</span><ChevronDown size={16} className={`ml-auto shrink-0 ${expanded ? 'rotate-180' : ''}`} /></>}<Ripple />
      </button>
      {expanded && <div id={`${id}-${index}`} className="ml-6 mr-2 space-y-0.5 border-l border-border pl-2">{item.children.map(child => itemLink(child, true))}</div>}
    </div>;
  })}</nav>;
}
export function DentAiShell({ children, headerActions, title, items, brandHref, brandTo, roleClass, doctor = false, admin = false, pending = false, unknown = false, isVideoCall = false, navigationLabel = 'Chức năng theo vai trò', contentWidth = 'max-w-7xl' }: {
  children: ReactNode; headerActions: ReactNode; title: ReactNode; items: ShellItem[]; brandHref?: string; brandTo?: string;
  roleClass: string; doctor?: boolean; admin?: boolean; pending?: boolean; unknown?: boolean; isVideoCall?: boolean; navigationLabel?: string; contentWidth?: string;
}) {
  const { pathname } = useLocation();
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    if (!doctor || !isVideoCall) return;
    const tablet = matchMedia('(min-width: 768px) and (max-width: 1279px)');
    const applyDefault = () => { if (tablet.matches) setCollapsed(true); };
    applyDefault(); tablet.addEventListener('change', applyDefault);
    return () => tablet.removeEventListener('change', applyDefault);
  }, [doctor, isVideoCall]);
  const trigger = useRef<HTMLButtonElement>(null);
  const drawerId = useId();
  useEffect(() => { setMobile(false); }, [pathname]);
  useEffect(() => {
    const breakpoint = matchMedia(doctor ? '(min-width: 768px)' : '(min-width: 1024px)');
    const close = () => { if (breakpoint.matches) setMobile(false); };
    breakpoint.addEventListener('change', close); return () => breakpoint.removeEventListener('change', close);
  }, [doctor]);
  const brandContent = <><ShieldPlus size={doctor || admin ? 30 : 22} className="shrink-0" />{!collapsed && <span className={`font-dentai-serif whitespace-nowrap font-bold ${doctor || admin ? 'text-[25px]' : 'text-[17px]'}`}>DentAI</span>}<Ripple /></>;
  const brandClass = 'p-ripple relative flex h-14 shrink-0 items-center gap-2 overflow-hidden border-b border-border px-4 text-primary';
  const brand = brandTo !== undefined ? <Link to={brandTo} className={brandClass} aria-label="DentAI - Tổng quan">{brandContent}</Link> : <a href={brandHref} className={brandClass} aria-label="DentAI - Tổng quan">{brandContent}</a>;
  const nav = (compact: boolean) => unknown ? <div aria-hidden="true" className="flex-1 space-y-5 p-5">{Array.from({length:8},(_,index)=><Skeleton key={index} className="h-5 w-full" />)}</div>
    : <Navigation items={items} compact={compact} close={() => setMobile(false)} expand={() => setCollapsed(false)} name={navigationLabel} />;
  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return;
    const elements = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])')).filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0);
    const first = elements[0], last = elements[elements.length - 1];
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  return <div inert={mobile || undefined} className={`${roleClass} flex h-[100dvh] overflow-hidden bg-background text-foreground`}>
    <Tooltip target=".tele-shell-nav-link" position="right" />
    <aside inert={pending || undefined} aria-label={doctor ? 'Thanh điều hướng bác sĩ' : 'Điều hướng chính'} className={`hidden shrink-0 flex-col border-r border-border bg-card ${doctor ? 'md:flex' : 'lg:flex'} ${collapsed ? 'w-16' : doctor || admin ? 'w-64' : 'w-60'}`}>
      {brand}{nav(collapsed)}
      <Button type="button" variant="ghost" className="h-11 shrink-0 rounded-none border-t border-border p-0 text-muted-foreground" aria-label={collapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronRight size={20}/> : <ChevronLeft size={20}/>}</Button>
    </aside>
    <Sidebar id={drawerId} visible={mobile && !pending} onHide={() => setMobile(false)} blockScroll position="left" closeIcon={<X size={20}/>} ariaCloseLabel="Đóng điều hướng"
      className={`tele-shell-drawer ${roleClass} ${doctor || admin ? 'w-64' : 'w-60'} max-w-[calc(100vw-2rem)] [&_.p-sidebar-content]:flex [&_.p-sidebar-content]:min-h-0 [&_.p-sidebar-content]:flex-1 [&_.p-sidebar-content]:flex-col [&_.p-sidebar-content]:p-0`} header={<span className="font-dentai-serif text-lg font-semibold text-primary">DentAI</span>}
      transitionOptions={{ timeout: 300, onExited: () => { if (trigger.current?.getClientRects().length) trigger.current.focus(); } }}
      aria-label="Điều hướng chính" onKeyDown={trapFocus}>
      {nav(false)}
    </Sidebar>
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <header inert={pending || undefined} className={`z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card ${doctor ? 'px-4 md:px-6' : 'px-3 sm:px-6'}`}>
        <div className="flex min-w-0 items-center gap-2 sm:gap-4"><Button ref={trigger} type="button" variant="ghost" size="icon" aria-label={doctor ? 'Mở menu' : 'Mở điều hướng'} aria-expanded={mobile} aria-controls={drawerId} onClick={() => setMobile(true)} className={`shrink-0 ${doctor ? 'md:hidden' : 'lg:hidden'}`}><Menu size={20}/></Button><div className="min-w-0 truncate">{title}</div></div>
        <div className="flex shrink-0 items-center gap-1">{headerActions}</div>
      </header>
      <main className={isVideoCall ? 'min-h-0 flex-1 overflow-hidden' : `min-h-0 flex-1 overflow-y-auto p-4 ${doctor ? 'md:p-6' : 'lg:p-6'}`}>{isVideoCall ? children : <div className={`mx-auto w-full ${contentWidth}`}>{children}</div>}</main>
    </div>
  </div>;
}
