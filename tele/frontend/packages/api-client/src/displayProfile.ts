import type { UserOut } from './authApi';

/** Không đưa địa chỉ định danh nội bộ lên bất kỳ vị trí hiển thị hồ sơ nào. */
export function profileText(value?: string | null): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value?.trim();
  return text && !/@dentai\.local\b/i.test(text) ? text : undefined;
}

export function mergeDisplayProfile(user: UserOut, previous?: UserOut | null): UserOut {
  const sameUser = previous?.id === user.id && previous?.role === user.role;
  return { ...user,
    full_name: profileText(user.full_name) || (sameUser ? profileText(previous?.full_name) : undefined),
    display_email: profileText(user.display_email) || (sameUser ? profileText(previous?.display_email) : undefined),
  };
}

/** Source timestamps use fixed-width UTC microseconds for an exact lexical order. */
export function profileVersion(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00$/.test(value)
    && Number.isFinite(Date.parse(value)) ? value : undefined;
}
