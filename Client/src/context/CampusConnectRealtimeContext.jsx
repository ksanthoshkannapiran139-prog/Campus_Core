import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth as useCampusCoreAuth } from './AuthContext.jsx';
import { ACTIVE_ROLES } from '../routes/navigation.js';
import {
  DEFAULT_CC_PREFERENCES,
  establishEmbeddedCampusConnectSession,
  resetEmbeddedBootCache
} from '../services/campusConnectSession.js';
import {
  setAccessToken as setCcAccessToken,
  setAuthHandlers as setCcAuthHandlers
} from '../../../apps/campusconnect/client/src/services/apiClient.js';
import { ccAuthApi } from '../../../apps/campusconnect/client/src/services/ccService.js';
import {
  acquireSharedCampusConnectSocket,
  emitWithAck,
  releaseSharedCampusConnectSocket
} from '../../../apps/campusconnect/client/src/services/socketClient.js';
import { CallOverlay } from '../../../apps/campusconnect/client/src/components/CallOverlay.jsx';

export const CampusConnectRealtimeContext = createContext(null);

export function useOptionalCampusConnectRealtime() {
  return useContext(CampusConnectRealtimeContext);
}

export function CampusConnectRealtimeProvider({ children }) {
  const { user: campusCoreUser } = useCampusCoreAuth();
  const navigate = useNavigate();

  const [ccUser, setCcUser] = useState(null);
  const [preferences, setPreferences] = useState(DEFAULT_CC_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [socket, setSocket] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [incomingCall, setIncomingCall] = useState(null);
  const [pendingCallAction, setPendingCallAction] = useState(null);
  const [workspaceActive, setWorkspaceActive] = useState(false);

  const ccUserRef = useRef(null);
  const workspaceActiveRef = useRef(false);
  const socketRef = useRef(null);
  const incomingCallRef = useRef(null);
  const campusCoreUserRef = useRef(campusCoreUser);
  campusCoreUserRef.current = campusCoreUser;

  useEffect(() => {
    incomingCallRef.current = incomingCall;
  }, [incomingCall]);

  const campusCoreUserId = campusCoreUser?.id || null;
  const campusCoreRole = campusCoreUser?.role || null;
  const canUseCampusConnect = Boolean(campusCoreUserId && ACTIVE_ROLES.includes(campusCoreRole));

  const setWorkspaceCallActive = useCallback((isActive) => {
    workspaceActiveRef.current = Boolean(isActive);
    setWorkspaceActive(Boolean(isActive));
    if (isActive && incomingCallRef.current?._id) {
      const activeIncoming = incomingCallRef.current;
      incomingCallRef.current = null;
      setIncomingCall(null);
      setPendingCallAction((prev) => prev || { callSession: activeIncoming, action: 'incoming' });
    } else if (isActive) {
      setIncomingCall(null);
    }
  }, []);

  const consumePendingCallAction = useCallback(() => {
    setPendingCallAction(null);
  }, []);

  const bootstrapRealtime = useCallback(async () => {
    const activeCoreUser = campusCoreUserRef.current;
    if (!campusCoreUserId || !activeCoreUser || !ACTIVE_ROLES.includes(activeCoreUser.role)) {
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

      const sharedSock = acquireSharedCampusConnectSocket({
        userId: session.user.id,
        onRefreshSession: async () => {
          resetEmbeddedBootCache();
          const refreshed = await establishEmbeddedCampusConnectSession(campusCoreUserRef.current);
          ccUserRef.current = refreshed.user;
          setCcUser(refreshed.user);
          return refreshed;
        }
      });
      socketRef.current = sharedSock;
      setSocket(sharedSock);
      setSocketConnected(Boolean(sharedSock.connected));
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Unable to connect to CampusConnect service. Verify the CampusConnect backend is running.'
      );
    } finally {
      setLoading(false);
    }
  }, [campusCoreUserId, campusCoreRole]);

  useEffect(() => {
    if (!canUseCampusConnect) {
      ccUserRef.current = null;
      setCcUser(null);
      setSocket(null);
      setSocketConnected(false);
      setIncomingCall(null);
      setPendingCallAction(null);
      releaseSharedCampusConnectSocket({ force: true });
      return undefined;
    }

    let active = true;
    const cleanupHandlers = setCcAuthHandlers({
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

    bootstrapRealtime();

    return () => {
      active = false;
      cleanupHandlers();
      releaseSharedCampusConnectSocket({ force: false });
    };
  }, [canUseCampusConnect, bootstrapRealtime]);

  useEffect(() => {
    if (!socket) return undefined;

    const handleConnect = () => setSocketConnected(true);
    const handleDisconnect = () => setSocketConnected(false);

    const handleGlobalIncoming = ({ callSession }) => {
      if (!callSession?._id || workspaceActiveRef.current) return;
      console.info('[CampusConnect Global Call]', {
        callId: callSession._id,
        event: 'call:incoming_received',
        recipientId: ccUserRef.current?.id
      });
      if (socket.connected) {
        socket.emit('call:incoming:ack', { callId: callSession._id });
      }
      setIncomingCall(callSession);
    };

    const handleGlobalTerminal = ({ callSession } = {}) => {
      if (!callSession?._id) return;
      const endedById = callSession?.endedBy?._id?.toString() || callSession?.endedBy?.toString();
      if (
        !workspaceActiveRef.current &&
        incomingCallRef.current?._id === callSession._id &&
        socket.connected &&
        endedById !== ccUserRef.current?.id
      ) {
        socket.emit('call:end:ack', { callId: callSession._id });
      }
      setIncomingCall((prev) => (prev?._id === callSession._id ? null : prev));
      setPendingCallAction((prev) => (prev?.callSession?._id === callSession._id ? null : prev));
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('call:incoming', handleGlobalIncoming);
    socket.on('call:ended', handleGlobalTerminal);
    socket.on('call:rejected', handleGlobalTerminal);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('call:incoming', handleGlobalIncoming);
      socket.off('call:ended', handleGlobalTerminal);
      socket.off('call:rejected', handleGlobalTerminal);
    };
  }, [socket]);

  const updatePreferencesState = useCallback(async (updates) => {
    const updated = await ccAuthApi.updatePreferences(updates);
    setPreferences(updated);
    return updated;
  }, []);

  const retryConnection = useCallback(() => {
    resetEmbeddedBootCache();
    bootstrapRealtime();
  }, [bootstrapRealtime]);

  async function handleGlobalAccept() {
    if (!incomingCall?._id) return;
    const acceptedSession = incomingCall;
    setIncomingCall(null);
    setPendingCallAction({ callSession: acceptedSession, action: 'accept' });
    navigate('/campusconnect');
  }

  async function handleGlobalReject() {
    if (!incomingCall?._id) return;
    const targetId = incomingCall._id;
    setIncomingCall(null);
    if (socketRef.current?.connected) {
      await emitWithAck(socketRef.current, 'call:reject', { callId: targetId }).catch(() => {});
    }
  }

  return (
    <CampusConnectRealtimeContext.Provider
      value={{
        ccUser,
        preferences,
        loading,
        error,
        socket,
        socketConnected,
        pendingCallAction,
        consumePendingCallAction,
        setWorkspaceCallActive,
        updatePreferencesState,
        retryConnection
      }}
    >
      {children}
      {!workspaceActive && incomingCall && (
        <div className="cc-root">
          <CallOverlay
            callState={{
              callId: incomingCall._id,
              role: 'callee',
              conversationId: incomingCall.conversation,
              callType: incomingCall.callType,
              peerName: incomingCall.caller?.name || 'CampusCore User',
              phase: 'incoming',
              connectionLabel: 'Incoming call'
            }}
            onAccept={handleGlobalAccept}
            onReject={handleGlobalReject}
          />
        </div>
      )}
    </CampusConnectRealtimeContext.Provider>
  );
}
