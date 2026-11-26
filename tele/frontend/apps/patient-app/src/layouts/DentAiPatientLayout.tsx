import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { CalendarDays, CalendarPlus, Dentistry, History, LayoutDashboard, OralDisease, Scan, Sparkles, DentAiShell } from '@app/ui';

export default function DentAiPatientLayout({ children, headerActions, pendingTarget }: { children: ReactNode; headerActions: ReactNode; pendingTarget?: string }) {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  const { pathname } = useLocation();
  const active = pendingTarget ?? pathname;
  const isCall = active.startsWith('/call/'), isRecord = active.startsWith('/medical-records/');
  const title = isCall ? 'Phòng tư vấn' : isRecord ? 'Bệnh án' : active==='/book' ? 'Đặt lịch tư vấn online' : active==='/appointments' ? 'Lịch khám của tôi' : 'Tổng quan';
  return <DentAiShell roleClass="dentai-patient" brandTo="/" pending={pendingTarget !== undefined} headerActions={headerActions} contentWidth={isCall?'max-w-7xl':'max-w-5xl'}
    title={<h1 className="font-dentai-serif truncate text-base font-semibold sm:text-lg">{title}</h1>}
    items={[
      {label:'Tổng quan',icon:LayoutDashboard,to:'/',active:active==='/'},
      {label:'AI hỗ trợ chẩn đoán lâm sàng',icon:Sparkles,children:[{label:'Chẩn đoán viêm lợi',icon:OralDisease,href:`${base}/gingivitis/`},{label:'Phim răng nanh ngầm 3D',icon:Scan,href:`${base}/scans/`},{label:'Chẩn đoán mảng bám răng',icon:Dentistry,href:`${base}/plaque/`}]},
      {label:'Đặt lịch tư vấn online',icon:CalendarPlus,to:'/book',active:active==='/book'},
      {label:'Lịch khám của tôi',icon:CalendarDays,to:'/appointments',active:active==='/appointments'||isCall||isRecord},
      {label:'Lịch sử',icon:History,href:`${base}/history/`},
    ]}>{children}</DentAiShell>;
}
