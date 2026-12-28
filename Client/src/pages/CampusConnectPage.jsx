import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth as useCampusCoreAuth } from '../context/AuthContext.jsx';
import { useOptionalCampusConnectRealtime } from '../context/CampusConnectRealtimeContext.jsx';
import {
  DEFAULT_CC_PREFERENCES,
  clearEmbeddedCampusConnectSession,
  configureSameOriginCampusConnectTransport,
  establishEmbeddedCampusConnectSession,
  resetEmbeddedBootCache
} from '../services/campusConnectSession.js';
import { WorkspacePage } from '../../../apps/campusconnect/client/src/pages/WorkspacePage.jsx';
import { AuthContext as CcAuthContext } from '../../../apps/campusconnect/client/src/context/AuthContext.jsx';
import {
  getAccessToken as getCcAccessToken,
  setAccessToken as setCcAccessToken,
  setAuthHandlers as setCcAuthHandlers
} from '../../../apps/campusconnect/client/src/services/apiClient.js';
import { ccAuthApi } from '../../../apps/campusconnect/client/src/services/ccService.js';

export {
  configureSameOriginCampusConnectTransport,
  clearEmbeddedCampusConnectSession,
  resetEmbeddedBootCache,
  establishEmbeddedCampusConnectSession
};

export function EmbeddedCampusConnectWorkspace({
  ccUser,
  preferences,
  onSavePreferences,
  onLogout,
  externalSocket = null,
  externalSocketConnected = false,
  pendingCallAction = null,
  onConsumePendingCallAction = null,
  onWorkspaceCallActiveChange = null
}) {
  return (
    <CcAuthContext.Provider
      value={{
        user: ccUser,
        preferences: preferences || DEFAULT_CC_PREFERENCES,
        loading: false,
        completeHandoff: async () => ccUser,
        savePreferences: onSavePreferences,
        logout: onLogout
      }}
    >
      <WorkspacePage
        embedded
        externalSocket={externalSocket}
        externalSocketConnected={externalSocketConnected}
        pendingCallAction={pendingCallAction}
        onConsumePendingCallAction={onConsumePendingCallAction}
        onWorkspaceCallActiveChange={onWorkspaceCallActiveChange}
      />
    </CcAuthContext.Provider>
  );
}

export function CampusConnectPage() {
  const { user: campusCoreUser, logout: campusCoreLogout } = useCampusCoreAuth();
  const realtime = useOptionalCampusConnectRealtime();
  const realtimeRef = useRef(realtime);
  realtimeRef.current = realtime;

  const [ccUser, setCcUser] = useState(null);
  const ccUserRef = useRef(null);
  const campusCoreUserRef = useRef(campusCoreUser);
  campusCoreUserRef.current = campusCoreUser;

  const [preferences, setPreferences] = useState(DEFAULT_CC_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const campusCoreUserId = campusCoreUser?.id || null;

  const initSession = useCallback(async () => {
    if (realtimeRef.current) return;
    const activeCoreUser = campusCoreUserRef.current;
    if (!campusCoreUserId || !activeCoreUser) return;

    if (ccUserRef.current?.id === campusCoreUserId && getCcAccessToken()) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const session = await establishEmbeddedCampusConnectSession(activeCoreUser);
      ccUserRef.current = session.user;
      setCcUser(session.user);
      setPreferences(session.preferences || DEFAULT_CC_PREFERENCES);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Unable to connect to CampusConnect service. Verify the CampusConnect backend is running.'
      );
    } finally {
      setLoading(false);
    }
  }, [campusCoreUserId]);

  useEffect(() => {
    if (realtimeRef.current) return undefined;
    let active = true;
    const cleanup = setCcAuthHandlers({
      onSessionRefreshed: (session) => {
        if (active && session?.user) {
          ccUserRef.current = session.user;
          setCcUser((prev) => (prev?.id === session.user.id ? prev : session.user));
        }
      },
      onAuthFailure: () => {
        if (active) {
          setCcAccessToken(null);
          ccUserRef.current = null;
          resetEmbeddedBootCache();
          setError('Your CampusConnect communication session expired. Retry to reconnect.');
        }
      }
    });

    initSession();
    return () => {
      active = false;
      cleanup();
    };
  }, [initSession]);

  async function handleSavePreferences(updates) {
    if (realtime) {
      return realtime.updatePreferencesState(updates);
    }
    const updated = await ccAuthApi.updatePreferences(updates);
    setPreferences(updated);
    return updated;
  }

  const activeUser = realtime ? realtime.ccUser : ccUser;
  const activePreferences = realtime ? realtime.preferences : preferences;
  const activeLoading = realtime ? realtime.loading : loading;
  const activeError = realtime ? realtime.error : error;

  if (activeLoading) {
    return (
      <div className="cc-root cc-embedded" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div className="cc-card" style={{ padding: 24, textAlign: 'center', maxWidth: 420 }}>
          <strong style={{ display: 'block', marginBottom: 6 }}>Connecting to CampusConnect</strong>
          <span style={{ fontSize: '0.88rem', color: 'var(--cc-text-secondary)' }}>
            Initializing real-time messaging, groups, file sharing, and calling for {campusCoreUser?.name}...
          </span>
        </div>
      </div>
    );
  }

  if (activeError || !activeUser) {
    return (
      <div className="cc-root cc-embedded" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div className="cc-card" style={{ padding: 24, maxWidth: 480, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <strong style={{ fontSize: '1.02rem' }}>CampusConnect Unavailable</strong>
          <p style={{ margin: 0, color: 'var(--cc-danger)', fontSize: '0.9rem' }}>
            {activeError || 'Unable to establish CampusConnect session.'}
          </p>
          <button
            type="button"
            className="cc-btn cc-btn-primary"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => {
              if (realtime) {
                realtime.retryConnection();
              } else {
                resetEmbeddedBootCache();
                initSession();
              }
            }}
          >
            <RefreshCw size={15} />
            <span>Retry Connection</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <EmbeddedCampusConnectWorkspace
      ccUser={activeUser}
      preferences={activePreferences}
      onSavePreferences={handleSavePreferences}
      onLogout={campusCoreLogout}
      externalSocket={realtime?.socket || null}
      externalSocketConnected={Boolean(realtime?.socketConnected)}
      pendingCallAction={realtime?.pendingCallAction || null}
      onConsumePendingCallAction={realtime?.consumePendingCallAction || null}
      onWorkspaceCallActiveChange={realtime?.setWorkspaceCallActive || null}
    />
  );
}
