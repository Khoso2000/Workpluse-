import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { apiFetch, auth } from '../lib/firebase';
import type { UserRole, VerifiedSession } from '../types/workpulse';

interface TenantContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  isAuthenticated: boolean;
  session: VerifiedSession | null;
  sessionLoading: boolean;
  sessionError: string | null;
  effectiveRole: UserRole;
  activePreviewRole: UserRole;
  setActivePreviewRole: (role: UserRole) => void;
  activeTenantLabel: string;
  activeTenantId: string | null;
  refreshSession: () => Promise<void>;
  signOutSession: () => Promise<void>;
}

const TenantContext = createContext<TenantContextValue | null>(null);

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<VerifiedSession | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [activePreviewRole, setActivePreviewRole] = useState<UserRole>('platform_owner');

  const resolveServerSession = useCallback(async (user: User | null) => {
    if (!user) {
      setSession(null);
      setSessionError(null);
      setSessionLoading(false);
      return;
    }

    setSessionLoading(true);
    setSessionError(null);
    try {
      const data = await apiFetch<VerifiedSession>('/api/v1/auth/session');
      setSession(data);
    } catch (err) {
      setSession(null);
      setSessionError(
        err instanceof Error ? err.message : 'Unable to verify active company membership.'
      );
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      void resolveServerSession(user);
    });
    return () => unsub();
  }, [resolveServerSession]);

  const refreshSession = useCallback(async () => {
    await resolveServerSession(auth.currentUser);
  }, [resolveServerSession]);

  const signOutSession = useCallback(async () => {
    try {
      if (auth.currentUser) {
        await apiFetch('/api/v1/auth/logout', { method: 'POST' });
      }
    } catch {
      // Proceed to clear client Firebase session even if server token revocation errored
    }
    await signOut(auth);
    setSession(null);
    setSessionError(null);
  }, []);

  const isAuthenticated = Boolean(firebaseUser && session?.authenticated);
  const effectiveRole: UserRole = isAuthenticated && session ? session.role : activePreviewRole;
  const activeTenantId: string | null = isAuthenticated && session ? session.tenantId : null;
  const activeTenantLabel = isAuthenticated && session
    ? session.isPlatformOwner
      ? 'Platform Control Plane (Verified)'
      : `${session.tenantName || session.tenantId} (${session.tenantPlan || 'active'})`
    : activePreviewRole === 'platform_owner'
    ? 'Platform Control Plane (Preview)'
    : 'Unauthenticated Preview (Sign in via WhatsApp)';

  return (
    <TenantContext.Provider
      value={{
        firebaseUser,
        authReady,
        isAuthenticated,
        session,
        sessionLoading,
        sessionError,
        effectiveRole,
        activePreviewRole,
        setActivePreviewRole,
        activeTenantLabel,
        activeTenantId,
        refreshSession,
        signOutSession,
      }}
    >
      {children}
    </TenantContext.Provider>
  );
};

export function useTenantContext(): TenantContextValue {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenantContext must be used inside TenantProvider.');
  }
  return ctx;
}
