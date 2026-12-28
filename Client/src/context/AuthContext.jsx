import { createContext, useContext, useEffect, useRef, useState } from 'react';
import * as authService from '../services/authService.js';
import { setAccessToken, setAuthHandlers } from '../services/apiClient.js';
import { clearEmbeddedCampusConnectSession } from '../pages/CampusConnectPage.jsx';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const sessionVersionRef = useRef(0);

  useEffect(() => {
    let active = true;
    const version = ++sessionVersionRef.current;

    const cleanupHandlers = setAuthHandlers({
      onSessionRefreshed: (session) => {
        if (active && sessionVersionRef.current === version && session?.user) {
          setUser(session.user);
        }
      },
      onAuthFailure: () => {
        if (active && sessionVersionRef.current === version) {
          setAccessToken(null);
          setUser(null);
        }
      }
    });

    async function restoreSession() {
      try {
        const session = await authService.refreshSession();
        if (!active || sessionVersionRef.current !== version) return;
        setAccessToken(session.accessToken);
        setUser(session.user);
      } catch {
        if (!active || sessionVersionRef.current !== version) return;
        setAccessToken(null);
        setUser(null);
      } finally {
        if (active && sessionVersionRef.current === version) {
          setLoading(false);
        }
      }
    }

    restoreSession();
    return () => {
      active = false;
      cleanupHandlers();
    };
  }, []);

  async function login(email, password) {
    sessionVersionRef.current += 1;
    const session = await authService.login(email, password);
    setAccessToken(session.accessToken);
    setUser(session.user);
    setLoading(false);
    return session.user;
  }

  async function logout() {
    sessionVersionRef.current += 1;
    try {
      await Promise.allSettled([authService.logout(), clearEmbeddedCampusConnectSession()]);
    } finally {
      setAccessToken(null);
      setUser(null);
      setLoading(false);
    }
  }

  async function updateProfile(payload) {
    const updatedUser = await authService.updateProfile(payload);
    setUser(updatedUser);
    return updatedUser;
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
