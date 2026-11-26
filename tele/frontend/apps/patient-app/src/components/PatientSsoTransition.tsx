import { Skeleton, SkeletonCard, SsoStatus } from '@app/ui';
import DentAiPatientLayout from '../layouts/DentAiPatientLayout';

export default function PatientSsoTransition({ target, error }: { target: string; error?: string }) {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  const origin = 'https://tele.invalid';
  let safe = new URL('/', origin);
  try {
    const parsed = new URL(target, origin);
    if (target.startsWith('/') && parsed.origin === origin) safe = parsed;
  } catch {
    // Đích không hợp lệ chỉ hiển thị khung mặc định; backend vẫn quyết định quyền và đích SSO.
  }
  const path = safe.pathname;
  const retry = new URL(path==='/book'?`${base}/telemedicine/`:path==='/'?`${base}/dashboard/`:`${base}/appointments/`);
  // Chỉ giữ ID hợp lệ của liên kết AI; backend vẫn kiểm tra quyền ca/ảnh khi tạo vé mới.
  if (path==='/book') {
    for (const [source,destination] of [['dental_case_id','case_id'],['image_id','image_id']]) {
      const value=safe.searchParams.get(source);if(value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)))retry.searchParams.set(destination,value);
    }
  }
  return <DentAiPatientLayout pendingTarget={path} headerActions={<div aria-hidden="true" className="flex items-center gap-3"><Skeleton circle className="size-8"/><Skeleton className="hidden h-4 w-28 sm:block"/></div>}>
    <SsoStatus error={error} retryUrl={retry.toString()} loadingText="Đang mở trang bệnh nhân…"><div className="space-y-4"><Skeleton className="h-10 w-full"/><SkeletonCard/><SkeletonCard/></div></SsoStatus>
  </DentAiPatientLayout>;
}
