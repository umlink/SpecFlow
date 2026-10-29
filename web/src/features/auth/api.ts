// Auth lifecycle belongs to the public session layer; UI features consume this boundary.
export {
  loginSession,
  logoutSession,
  recoverSession,
  switchTenantSession,
} from '@/lib/auth/session';
export type { LoginInput } from '@/lib/auth/session';
