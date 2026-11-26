import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { DeferredContent, NotificationBell, AccountMenu } from '@app/ui';
import { useAuthStore, logoutToDentAI } from '@app/api-client';
import { useNotificationSocket } from '../hooks/useNotificationSocket';
import { useNotifications, useMarkRead, useMarkAllRead } from '../hooks/useNotifications';
import DentAiPatientLayout from './DentAiPatientLayout';
import { appointmentNotificationTarget } from '../lib/appointmentChange';

export default function AppLayout() {
  useNotificationSocket();
  const user = useAuthStore(state=>state.user);
  const notifications = useNotifications();
  const markRead = useMarkRead(), markAllRead = useMarkAllRead();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  return <DentAiPatientLayout headerActions={<>
    <NotificationBell notifications={notifications.data?.results ?? []} unreadCount={notifications.data?.unread_count}
      syncPending={notifications.data?.sync_pending} loading={notifications.isPending} error={notifications.isError} onRefresh={()=>void notifications.refetch()}
      onMarkRead={id=>markRead.mutateAsync(id)} onMarkAllRead={()=>markAllRead.mutateAsync()} onItemClick={item=>{
        if(item.source==='dentai') { if(item.link?.startsWith('/') && !item.link.startsWith('//') && !item.link.includes('\\')) window.location.assign(base+item.link); }
        else { const target = appointmentNotificationTarget(item); if (target) navigate(target); }
      }} />
    {user && <AccountMenu name={user.full_name} email={user.display_email || user.email} role={user.role} baseUrl={base} onLogout={()=>logoutToDentAI(base)} />}
  </>}><DeferredContent resetKey={`${user?.id}:${user?.role}:${pathname}`}><Outlet/></DeferredContent></DentAiPatientLayout>;
}
