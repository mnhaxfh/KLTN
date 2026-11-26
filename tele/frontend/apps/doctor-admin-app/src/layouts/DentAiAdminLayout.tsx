import type { ComponentType, ReactNode } from 'react';
import { BreadCrumb, ChevronRight, DentAiShell, type ShellItem } from '@app/ui';
import navigation from '../../../../../../shared/ui/admin-navigation.json';

type AdminEntry = { label: string; icon: string; href?: string; teleTarget?: string; children?: AdminEntry[] };

function materialIcon(name: string): ComponentType<{ size?: number; className?: string }> {
  return function AdminIcon({ size = 20, className = '' }) {
    return <span aria-hidden="true" className={`dentai-material-symbol ${className}`} style={{ fontSize: size, width: size, height: size }}>{name}</span>;
  };
}

// Khởi tạo một lần để component biểu tượng không bị dựng lại khi trang cập nhật.
const items = (navigation as AdminEntry[]).map(function item(entry): ShellItem {
  return { label: entry.label, icon: materialIcon(entry.icon),
    ...(entry.teleTarget ? { to: entry.teleTarget, active: true } : { href: entry.href }),
    ...(entry.children ? { children: entry.children.map(item) } : {}) };
});

export default function DentAiAdminLayout({ children, headerActions, pending = false }: { children: ReactNode; headerActions: ReactNode; pending?: boolean }) {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  function absolute(item: ShellItem): ShellItem {
    return { ...item, href: item.href ? `${base}${item.href}/` : undefined, children: item.children?.map(absolute) };
  }
  return <DentAiShell admin roleClass="dentai-admin" brandHref={`${base}/dashboard/`} pending={pending}
    navigationLabel="Chức năng quản trị viên" headerActions={headerActions}
    title={<BreadCrumb aria-label="Đường dẫn trang" separatorIcon={<ChevronRight size={15}/>} className="overflow-hidden border-0 bg-transparent p-0 text-sm"
      model={[{label:'Tổng quan',url:`${base}/dashboard/`},{label:'Quản lý lịch trực',disabled:true}]} />}
    items={items.map(absolute)}>{children}</DentAiShell>;
}
