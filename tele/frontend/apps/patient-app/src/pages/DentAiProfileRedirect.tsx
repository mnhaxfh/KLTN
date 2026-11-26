import { useEffect } from 'react';

export default function DentAiProfileRedirect() {
  const base = (import.meta.env.VITE_DENTAI_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
  useEffect(() => { window.location.replace(`${base}/profile/`); }, [base]);
  return <p role="status">Đang mở hồ sơ cá nhân…</p>;
}
