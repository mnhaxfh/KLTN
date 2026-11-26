import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { DeferredContent, DentAiIconProvider, NotificationBell, AccountMenu } from '@app/ui';
import { useAuthStore, logoutToDentAI, appointmentNotificationTarget } from '@app/api-client';
import { useNotificationSocket } from '../hooks/useNotificationSocket';
import { useNotifications, useMarkRead, useMarkAllRead } from '../hooks/useNotifications';
import DentAiDoctorLayout from './DentAiDoctorLayout';
import DentAiReceptionistLayout from './DentAiReceptionistLayout';
import DentAiAdminLayout from './DentAiAdminLayout';

export default function AppLayout() {
  useNotificationSocket();
  const notifications = useNotifications();
  const markRead = useMarkRead(), markAllRead = useMarkAllRead();
  const user = useAuthStore(state => state.user);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  const title = pathname.startsWith('/call/') ? 'Phòng tư vấn' : pathname === '/schedule' ? 'Lịch làm việc' : pathname.startsWith('/medical-records/') ? 'Bệnh án' : pathname.startsWith('/doctor/patients/') ? 'Hồ sơ bệnh nhân' : 'Lịch hẹn của tôi';
  const actions = <>
    <NotificationBell notifications={notifications.data?.results ?? []} unreadCount={notifications.data?.unread_count}
      syncPending={notifications.data?.sync_pending} loading={notifications.isPending} error={notifications.isError} onRefresh={()=>void notifications.refetch()}
      onMarkRead={id=>markRead.mutateAsync(id)} onMarkAllRead={()=>markAllRead.mutateAsync()} onItemClick={item=>{
        if(item.source==='dentai') { if(item.link?.startsWith('/') && !item.link.startsWith('//') && !item.link.includes('\\')) window.location.assign(base+item.link); }
        else { const target = appointmentNotificationTarget(item, user?.role); if (target) navigate(target); }
      }} />
    {user && <AccountMenu name={user.full_name} role={user.role} email={user.display_email || user.email} baseUrl={base} onLogout={()=>logoutToDentAI(base)} />}
  </>;
  const content = <DeferredContent resetKey={`${user?.id}:${user?.role}:${pathname}`}><Outlet /></DeferredContent>;
  return <DentAiIconProvider>{user?.role==='doctor' ? <DentAiDoctorLayout pageTitle={title} isVideoCall={pathname.startsWith('/call/')} headerActions={actions}>{content}</DentAiDoctorLayout>
    : user?.role==='receptionist' ? <DentAiReceptionistLayout headerActions={actions}>{content}</DentAiReceptionistLayout>
      : user?.role==='admin' ? <DentAiAdminLayout headerActions={actions}>{content}</DentAiAdminLayout> : content}
  </DentAiIconProvider>;
}
