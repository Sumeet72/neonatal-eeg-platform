import type { AuthRole } from '@/auth/types';

/** The first screen of each kind of account. */
export function homeFor(role?: AuthRole | null): string {
  if (role === 'parent') return '/home';
  if (role === 'admin') return '/accounts';
  return '/dashboard';
}
