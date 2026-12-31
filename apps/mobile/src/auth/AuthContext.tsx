import type { AuthUserDto, UserRole } from '@chgps/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ApiClientError,
  authApi,
  meApi,
  refreshSessionSingleFlight,
  setSessionInvalidListener,
} from '../api/client';
import { clearAllCachedPasses, clearPushConsentForUser, getStoredPushConsent } from './qrCache';
import {
  clearSessionTokens,
  getStoredRefreshToken,
  saveStoredRefreshToken,
  setAccessTokenInMemory,
} from './tokenStorage';

export function getHomeRouteForRole(
  role: UserRole,
): '/(admin)' | '/(student)' | '/(warden)' | '/(guard)' {
  switch (role) {
    case 'ADMIN':
      return '/(admin)';
    case 'STUDENT':
      return '/(student)';
    case 'WARDEN':
      return '/(warden)';
    case 'SECURITY_GUARD':
      return '/(guard)';
  }
}

export interface AuthContextValue {
  initializing: boolean;
  user: AuthUserDto | null;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  signIn: (identifier: string, password: string) => Promise<AuthUserDto>;
  signOut: () => Promise<void>;
  signOutAll: () => Promise<void>;
  submitPasswordChange: (currentPassword: string, newPassword: string) => Promise<AuthUserDto>;
  refreshProfile: () => Promise<AuthUserDto>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useEffect(() => {
    setSessionInvalidListener((reason) => {
      void clearAllCachedPasses();
      setUser(null);
      setSessionNotice(reason);
    });
    return () => setSessionInvalidListener(null);
  }, []);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        const storedRefresh = await getStoredRefreshToken();
        if (!storedRefresh) {
          return;
        }
        const refreshedAccess = await refreshSessionSingleFlight();
        if (!refreshedAccess) {
          return;
        }
        const me = await authApi.me();
        if (active) {
          setUser(me.user);
        }
      } catch {
        await clearSessionTokens();
        if (active) {
          setUser(null);
        }
      } finally {
        if (active) {
          setInitializing(false);
        }
      }
    };
    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (identifier: string, password: string) => {
    setSessionNotice(null);
    const data = await authApi.login(identifier, password);
    setAccessTokenInMemory(data.accessToken);
    await saveStoredRefreshToken(data.refreshToken);
    setUser(data.user);
    return data.user;
  }, []);

  const signOut = useCallback(async () => {
    const activeUserId = user?.id;
    try {
      if (activeUserId) {
        const pushConsent = await getStoredPushConsent(activeUserId);
        if (pushConsent.token) {
          await meApi.unregisterDevice(pushConsent.token).catch(() => undefined);
        }
        await clearPushConsentForUser(activeUserId);
      }
      await authApi.logout();
    } catch {
      // Clear local session regardless of network failure on logout.
    } finally {
      await Promise.all([clearSessionTokens(), clearAllCachedPasses()]);
      setUser(null);
    }
  }, [user?.id]);

  const signOutAll = useCallback(async () => {
    const activeUserId = user?.id;
    try {
      if (activeUserId) {
        await clearPushConsentForUser(activeUserId);
      }
      await authApi.logoutAll();
    } finally {
      await Promise.all([clearSessionTokens(), clearAllCachedPasses()]);
      setUser(null);
    }
  }, [user?.id]);

  const submitPasswordChange = useCallback(async (currentPassword: string, newPassword: string) => {
    const data = await authApi.changePassword(currentPassword, newPassword);
    setAccessTokenInMemory(data.accessToken);
    await saveStoredRefreshToken(data.refreshToken);
    setUser(data.user);
    return data.user;
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await authApi.me();
      setUser(res.user);
      return res.user;
    } catch (err: unknown) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        if (err.code !== 'PASSWORD_CHANGE_REQUIRED') {
          await clearSessionTokens();
          setUser(null);
        }
      }
      throw err;
    }
  }, []);

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);

  const value = useMemo(
    () => ({
      initializing,
      user,
      sessionNotice,
      clearSessionNotice,
      signIn,
      signOut,
      signOutAll,
      submitPasswordChange,
      refreshProfile,
    }),
    [
      initializing,
      user,
      sessionNotice,
      clearSessionNotice,
      signIn,
      signOut,
      signOutAll,
      submitPasswordChange,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
