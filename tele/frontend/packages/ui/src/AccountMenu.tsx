import { useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Avatar } from 'primereact/avatar';
import { Menu } from 'primereact/menu';
import { Ripple } from 'primereact/ripple';
import { Tag } from 'primereact/tag';
import { ChevronDown, ChevronUp, LogOut, UserRound } from './DentAiIcons';
import { useUI } from './UIProvider';
import { profileText } from '@app/api-client';

const labels: Record<string, string> = { doctor: 'Bác sĩ (Giảng viên)', patient: 'Bệnh nhân', receptionist: 'Lễ tân', admin: 'Quản trị viên', super_admin: 'Quản trị viên' };
export function AccountMenu({ name: profileName, email: profileEmail, role, baseUrl, onLogout }: {
  name?: string | null; email?: string | null; role: string; baseUrl: string; onLogout: () => void | Promise<void>;
}) {
  const name = profileText(profileName) || labels[role] || 'Tài khoản';
  const email = profileText(profileEmail);
  const { pathname, search, hash } = useLocation();
  const { identity, notify } = useUI();
  const key = `${identity}:${pathname}${search}${hash}`;
  const menu = useRef<Menu>(null);
  const pending = useRef(false);
  const [opened, setOpened] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const open = opened === key;
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
  async function logout() {
    if (pending.current) return;
    pending.current = true; setLoggingOut(true);
    try { await onLogout(); }
    catch { pending.current = false; setLoggingOut(false); notify({severity: 'error', summary: 'Chưa đăng xuất được', detail: 'Vui lòng thử lại.'}); }
  }
  const Chevron = open ? ChevronUp : ChevronDown;
  return <>
    {/* D6: khối tên/vai trò dùng trigger native với Ripple, menu/Avatar/Tag của PrimeReact. */}
    <button type="button" aria-label="Menu tài khoản" aria-haspopup="menu" aria-expanded={open} aria-controls="tele-account-menu" disabled={loggingOut}
      onClick={event => menu.current?.toggle(event)} className="p-ripple relative flex min-h-11 items-center gap-3 overflow-hidden rounded-xl p-2 hover:bg-muted disabled:opacity-50">
      <Avatar label={initials} shape="circle" aria-label={`Ảnh đại diện của ${name}`} className="size-8 shrink-0 bg-primary text-xs font-semibold text-primary-foreground" />
      <span className="hidden text-left sm:block"><span className="block max-w-[150px] truncate text-sm font-medium">{name}</span><span className="block text-xs text-muted-foreground">{labels[role] || role}</span></span>
      <Chevron size={18} className="text-muted-foreground" /><Ripple />
    </button>
    <Menu key={key} ref={menu} popup id="tele-account-menu" onShow={() => setOpened(key)} onHide={() => setOpened('')}
      className="w-[min(17rem,calc(100vw_-_2rem))]" model={[
        { disabled: true, template: () => <div className="space-y-1 border-b border-border px-4 py-3"><p className="break-words text-sm font-semibold">{name}</p>{email && <p className="break-words text-xs text-muted-foreground">{email}</p>}{!profileText(profileName) && !email && <p className="text-xs text-muted-foreground">Chưa có thông tin hồ sơ. Mở hồ sơ dentAI để kiểm tra.</p>}<Tag value={labels[role] || role} /></div> },
        { label: 'Hồ sơ & đổi mật khẩu', icon: <UserRound size={18} />, url: `${baseUrl.replace(/\/$/, '')}/profile/` },
        { separator: true },
        { label: loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất', icon: <LogOut size={18} />, disabled: loggingOut, command: () => void logout() },
      ]} />
  </>;
}
