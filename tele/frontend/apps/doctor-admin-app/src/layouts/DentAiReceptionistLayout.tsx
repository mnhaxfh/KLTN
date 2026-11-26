import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { CalendarCheck, CalendarClock, FolderShared, LayoutDashboard, DentAiShell } from '@app/ui';

export type ReceptionTarget = '/appointments' | '/receptionist/schedules';
export default function DentAiReceptionistLayout({ children, headerActions, pendingTarget }: { children: ReactNode; headerActions: ReactNode; pendingTarget?: ReceptionTarget }) {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  const { pathname } = useLocation();
  const active = pendingTarget ?? pathname;
  return <DentAiShell roleClass="dentai-receptionist" brandHref={`${base}/dashboard/`} pending={pendingTarget !== undefined} headerActions={headerActions}
    title={<h1 className="font-dentai-serif truncate text-base font-semibold sm:text-lg">{active==='/receptionist/schedules'?'Quản lý lịch bác sĩ':'Quản lý lịch tư vấn từ xa'}</h1>}
    items={[
      {label:'Tổng quan',icon:LayoutDashboard,href:`${base}/dashboard/`},
      {label:'Quản lý lịch bác sĩ',icon:CalendarClock,to:'/receptionist/schedules',active:active==='/receptionist/schedules'},
      {label:'Quản lý lịch tư vấn từ xa',icon:CalendarCheck,to:'/appointments',active:active==='/appointments'},
      {label:'Kho dữ liệu',icon:FolderShared,href:`${base}/reception/data/`},
    ]}>{children}</DentAiShell>;
}
