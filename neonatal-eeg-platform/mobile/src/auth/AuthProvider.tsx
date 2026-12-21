/**
 * AuthProvider — session state for the whole app.
 *
 * A session is either a real server session ('api') or the labelled demo
 * session ('demo'). The data source follows the session.
 */

import * as React from 'react';

import { setSignedOutHandler } from '@/api/client';
import { setDataSource } from '@/data/source';
import { apiAdapter, refreshSession } from './apiAdapter';
import { demoAdapter } from './demoAdapter';
import { AppSession, AuthAdapter, SignInCredentials } from './types';

export type AuthStatus = 'restoring' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  session: AppSession | null;
  adapter: AuthAdapter;
  signIn: (credentials: SignInCredentials) => Promise<void>;
  signOut: () => Promise<void>;
  /** Reloads the account from the server (after a profile change). */
  refresh: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);
const adapterFor = (kind: 'demo' | 'api' | undefined): AuthAdapter => (kind === 'api' ? apiAdapter : demoAdapter);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = React.useState<AuthStatus>('restoring');
  const [session, setSession] = React.useState<AppSession | null>(null);

  const apply = React.useCallback((next: AppSession | null) => {
    setDataSource(next?.kind === 'api' ? 'live' : 'mock');
    setSession(next);
    setStatus(next ? 'authenticated' : 'unauthenticated');
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const restored = (await apiAdapter.restore().catch(() => null)) ?? (await demoAdapter.restore().catch(() => null));
      if (!cancelled) apply(restored);
    })();
    setSignedOutHandler(() => apply(null));
    return () => {
      cancelled = true;
      setSignedOutHandler(null);
    };
  }, [apply]);

  const signIn = React.useCallback(
    async (credentials: SignInCredentials) => {
      const adapter = adapterFor(credentials.server ? 'api' : 'demo');
      await adapterFor(credentials.server ? 'demo' : 'api').signOut();
      apply(await adapter.signIn(credentials));
    },
    [apply],
  );

  const signOut = React.useCallback(async () => {
    await adapterFor(session?.kind).signOut();
    apply(null);
  }, [session, apply]);

  const refresh = React.useCallback(async () => {
    if (session?.kind === 'api') apply(await refreshSession(session));
  }, [session, apply]);

  const value = React.useMemo<AuthContextValue>(
    () => ({ status, session, adapter: adapterFor(session?.kind), signIn, signOut, refresh }),
    [status, session, signIn, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return context;
}
