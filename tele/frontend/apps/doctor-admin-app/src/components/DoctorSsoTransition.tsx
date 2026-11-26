import { DentAiIconProvider, Skeleton, SkeletonCard, SsoStatus } from '@app/ui';
import DentAiDoctorLayout from '../layouts/DentAiDoctorLayout';

export default function DoctorSsoTransition({ target, error }: { target: '/appointments' | '/schedule' | null; error: string }) {
  const title = target==='/schedule'?'Lịch làm việc':target==='/appointments'?'Lịch hẹn của tôi':'Đang mở trang';
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  const retryUrl = `${base}/telemedicine/${target==='/schedule'?'?next=schedule':''}`;
  return <DentAiIconProvider><DentAiDoctorLayout ssoTarget={target} pageTitle={title} isVideoCall={false}
    headerActions={<div aria-hidden="true" className="flex items-center gap-3"><Skeleton circle className="size-8"/><div className="hidden space-y-1.5 sm:block"><Skeleton className="h-3 w-28"/><Skeleton className="h-2.5 w-16"/></div></div>}>
    <SsoStatus error={error} retryUrl={retryUrl} loadingText={`Đang mở ${target==='/schedule'?'lịch làm việc':target==='/appointments'?'lịch hẹn của bạn':'trang của bạn'}…`}>
      {target==='/schedule'?<div className="grid gap-5 xl:grid-cols-2"><div className="space-y-4 rounded-xl border border-border bg-card p-5"><Skeleton className="mx-auto h-5 w-36"/><div className="grid grid-cols-7 gap-2">{Array.from({length:35},(_,index)=><Skeleton key={index} className="aspect-square min-h-10"/>)}</div></div><SkeletonCard/></div>
        : <div className="space-y-4"><Skeleton className="h-10 w-full"/>{Array.from({length:3},(_,index)=><SkeletonCard key={index}/>)}</div>}
    </SsoStatus>
  </DentAiDoctorLayout></DentAiIconProvider>;
}
