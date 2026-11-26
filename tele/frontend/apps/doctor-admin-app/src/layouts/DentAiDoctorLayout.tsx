import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { BreadCrumb, DentAiShell, CalendarCheck, CalendarClock, ChevronRight, Folder, History, MessageSquare, Settings, Sparkles, LayoutDashboard, Scan, OralDisease, Dentistry } from '@app/ui';

export default function DentAiDoctorLayout({ children, headerActions, pageTitle, isVideoCall, ssoTarget }: {
  children: ReactNode; headerActions: ReactNode; pageTitle: string; isVideoCall: boolean; ssoTarget?: '/appointments' | '/schedule' | null;
}) {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  const { pathname } = useLocation();
  const active = ssoTarget ?? pathname;
  return <DentAiShell doctor roleClass="dentai-doctor" brandHref={`${base}/dashboard/`} pending={ssoTarget !== undefined} unknown={ssoTarget === null}
    isVideoCall={isVideoCall} navigationLabel="Điều hướng chính" headerActions={headerActions}
    title={<><BreadCrumb separatorIcon={<ChevronRight size={15}/>} className="hidden border-0 bg-transparent p-0 text-sm lg:block" model={[{label:'Tổng quan',url:`${base}/dashboard/`},{label:pageTitle,disabled:true}]} /><span className="text-sm font-semibold lg:hidden">{pageTitle}</span></>}
    items={[
      {label:'Tổng quan',icon:LayoutDashboard,href:`${base}/dashboard/`},
      {label:'AI hỗ trợ chẩn đoán lâm sàng',icon:Sparkles,children:[{label:'Chẩn đoán viêm lợi',icon:OralDisease,href:`${base}/gingivitis/`},{label:'Phim răng nanh ngầm 3D',icon:Scan,href:`${base}/scans/`},{label:'Chẩn đoán mảng bám răng',icon:Dentistry,href:`${base}/plaque/`}]},
      {label:'Kho dữ liệu',icon:Folder,href:`${base}/library/`},
      {label:'Lịch hẹn của tôi',icon:CalendarCheck,to:'/appointments',active:active==='/appointments'||isVideoCall},
      {label:'Lịch làm việc',icon:CalendarClock,to:'/schedule',active:active==='/schedule'},
      {label:'Hỏi đáp với sinh viên',icon:MessageSquare,href:`${base}/chat/`},
      {label:'Lịch sử chẩn đoán AI',icon:History,href:`${base}/history/`},
      {label:'Cài đặt',icon:Settings,href:`${base}/settings/`},
    ]}>{children}</DentAiShell>;
}
