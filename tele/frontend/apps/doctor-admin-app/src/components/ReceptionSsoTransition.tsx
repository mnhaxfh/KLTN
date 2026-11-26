import { DentAiIconProvider, Skeleton, SkeletonCard, SsoStatus } from '@app/ui';
import DentAiReceptionistLayout, { type ReceptionTarget } from '../layouts/DentAiReceptionistLayout';

export default function ReceptionSsoTransition({ target, error }: { target: ReceptionTarget; error: string }) {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  const retryUrl = `${base}/reception/${target==='/receptionist/schedules'?'doctor-schedules':'appointments'}/`;
  return <DentAiIconProvider><DentAiReceptionistLayout pendingTarget={target} headerActions={<div aria-hidden="true" className="flex items-center gap-3"><Skeleton circle className="size-8"/><Skeleton className="hidden h-4 w-28 sm:block"/></div>}>
    <SsoStatus error={error} retryUrl={retryUrl} loadingText={`Đang mở ${target==='/receptionist/schedules'?'lịch bác sĩ':'lịch tư vấn từ xa'}…`}><div className="space-y-4"><Skeleton className="h-10 w-full"/><SkeletonCard/><SkeletonCard/></div></SsoStatus>
  </DentAiReceptionistLayout></DentAiIconProvider>;
}
