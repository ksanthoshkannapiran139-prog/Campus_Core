import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ccAuthApi } from '../services/ccService.js';
import { setAccessToken, setAuthHandlers } from '../services/apiClient.js';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [preferences, setPreferences] = useState({
    muteNotifications: false,
    showReadReceipts: true,
    showOnlineStatus: true,
    desktopAlerts: true
  });
  const [loading, setLoading] = useState(true);
  const versionRef = useRef(0);
  const handoffPromisesRef = useRef(new Map());

  useEffect(() => {
    let active = true;
    const ver = ++versionRef.current;

    const cleanup = setAuthHandlers({
      onSessionRefreshed: (session) => {
        if (active && versionRef.current === ver && session?.user) {
          setUser(session.user);
        }
      },
      onAuthFailure: () => {
        if (active && versionRef.current === ver) {
          setAccessToken(null);
          setUser(null);
        }
      }
    });

    async function bootstrap() {
      try {
        const session = await ccAuthApi.refreshSession();
        if (!active || versionRef.current !== ver) return;
        setAccessToken(session.accessToken);
        setUser(session.user);
        const me = await ccAuthApi.getMe().catch(() => null);
        if (active && versionRef.current === ver && me?.preferences) {
          setPreferences(me.preferences);
        }
      } catch {
        if (!active || versionRef.current !== ver) return;
        setAccessToken(null);
        setUser(null);
      } finally {
        if (active && versionRef.current === ver) {
          setLoading(false);
        }
      }
    }

    bootstrap();
    return () => {
      active = false;
      cleanup();
    };
  }, []);

  const completeHandoff = useCallback(async (code) => {
    const cleanCode = String(code || '').trim();
    if (!cleanCode) {
      throw new Error('Missing CampusCore SSO handoff credential.');
    }

    const existing = handoffPromisesRef.current.get(cleanCode);
    if (existing) {
      return existing;
    }

    versionRef.current += 1;
    const promise = (async () => {
      const session = await ccAuthApi.exchangeHandoff(cleanCode);
      setAccessToken(session.accessToken);
      setUser(session.user);
      setLoading(false);
      const me = await ccAuthApi.getMe().catch(() => null);
      if (me?.preferences) setPreferences(me.preferences);
      return session.user;
    })();

    handoffPromisesRef.current.set(cleanCode, promise);
    return promise;
  }, []);

  const savePreferences = useCallback(async (updates) => {
    const updated = await ccAuthApi.updatePreferences(updates);
    setPreferences(updated);
    return updated;
  }, []);

  const logout = useCallback(async () => {
    versionRef.current += 1;
    handoffPromisesRef.current.clear();
    try {
      await ccAuthApi.logout();
    } finally {
      setAccessToken(null);
      setUser(null);
      setLoading(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, preferences, loading, completeHandoff, savePreferences, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
