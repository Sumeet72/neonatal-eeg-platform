/**
 * Real sign-in against the NeuroAI v4 server.
 *
 * POST /api/auth/login returns a signed token (JWT) and the user. Only approved
 * doctor accounts can use this app; parents and the administrator use the website.
 * The token is stored in SecureStore; the password is never stored.
 */

import { api, clearToken, loadConnection, normaliseServer, saveConnection } from '@/api/client';
import { getPreference, removePreference, setPreference } from '@/storage/preferences';
import type { AppSession, AuthAdapter, ServerUser, SignInCredentials } from './types';

const SESSION_KEY = 'apiSession';

function toSession(user: ServerUser, server: string): AppSession {
  return {
    kind: 'api',
    displayName: user.name,
    email: user.email,
    role: user.role,
    user,
    createdAt: new Date().toISOString(),
    server,
  };
}

export const apiAdapter: AuthAdapter = {
  id: 'api',
  description: 'Signed in to the NeuroAI server with a real account.',

  async restore(): Promise<AppSession | null> {
    const { server, token } = await loadConnection();
    if (!server || !token) return null;
    try {
      const user = await api<ServerUser>('/auth/me', { quiet401: true });
      const session = toSession(user, server);
      await setPreference(SESSION_KEY, JSON.stringify(session));
      return session;
    } catch (cause) {
      // Server switched off: keep the last session so the app can say so on each screen.
      const status = (cause as { status?: number }).status;
      if (status === 0) {
        const raw = await getPreference(SESSION_KEY);
        if (raw) return JSON.parse(raw) as AppSession;
      }
      await clearToken();
      return null;
    }
  },

  async signIn({ email, password, server }: SignInCredentials): Promise<AppSession> {
    const base = normaliseServer(server ?? '');
    if (!email.trim()) throw new Error('Enter your email address.');
    if (!password) throw new Error('Enter your password.');
    const answer = await api<{ access_token: string; user: ServerUser }>('/auth/login', {
      base,
      json: { email: email.trim(), password },
      quiet401: true,
    });
    await saveConnection(base, answer.access_token);
    const session = toSession(answer.user, base);
    await setPreference(SESSION_KEY, JSON.stringify(session));
    return session;
  },

  async signOut(): Promise<void> {
    // Only this phone is signed out; the doctor's website session stays open.
    await clearToken();
    await removePreference(SESSION_KEY);
  },
};

/** Reads the account again after the person changed their details. */
export async function refreshSession(previous: AppSession): Promise<AppSession> {
  const user = await api<ServerUser>('/auth/me');
  const session = toSession(user, previous.server ?? '');
  await setPreference(SESSION_KEY, JSON.stringify(session));
  return session;
}
