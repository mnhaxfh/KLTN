import { DentAiIconProvider, Skeleton, SkeletonCard, SsoStatus } from '@app/ui';
import DentAiAdminLayout from '../layouts/DentAiAdminLayout';

export default function AdminSsoTransition({ error }: { error: string }) {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  return <DentAiIconProvider><DentAiAdminLayout pending headerActions={<div aria-hidden="true" className="flex items-center gap-3"><Skeleton circle className="size-8"/><Skeleton className="hidden h-4 w-28 sm:block"/></div>}>
    <SsoStatus error={error} retryUrl={`${base}/doctor-schedules/`} loadingText="Đang mở quản lý lịch trực…">
      <div className="space-y-4"><Skeleton className="h-10 w-full"/><SkeletonCard/><SkeletonCard/></div>
    </SsoStatus>
  </DentAiAdminLayout></DentAiIconProvider>;
}
