/**
 * Auth contracts.
 *
 * Two adapters exist: the labelled local demo login, and the real login against
 * the NeuroAI v4 server (POST /api/auth/login, JWT stored in SecureStore).
 */

export type AuthRole = 'doctor' | 'parent' | 'admin';

/** The signed-in person as the server describes them (GET /api/auth/me). */
export interface ServerUser {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  profile?: Record<string, unknown> | null;
}

export interface AppSession {
  /** 'demo' = local demonstration session, 'api' = real server session. */
  kind: 'demo' | 'api';
  displayName: string;
  email: string;
  role: AuthRole;
  createdAt: string;
  /** Server address for 'api' sessions. */
  server?: string;
  /** The full account for 'api' sessions. */
  user?: ServerUser;
}

export interface SignInCredentials {
  email: string;
  password: string;
  /** Present for a real server sign-in. */
  server?: string;
}

export interface AuthAdapter {
  readonly id: 'demo' | 'api';
  readonly description: string;
  restore(): Promise<AppSession | null>;
  signIn(credentials: SignInCredentials): Promise<AppSession>;
  signOut(): Promise<void>;
}
