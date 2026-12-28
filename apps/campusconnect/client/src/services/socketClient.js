import { io } from 'socket.io-client';
import { getAccessToken, requestSessionRefresh } from './apiClient.js';

let configuredSocketUrl = import.meta.env?.VITE_CC_SOCKET_URL || 'http://localhost:5200';
let configuredSocketPath = '/socket.io';

let sharedSocketEntry = null;
let sharedReleaseTimer = null;
let authRefreshInFlight = null;

export function configureSocketTransport({ url, path } = {}) {
  if (url !== undefined) {
    configuredSocketUrl = url;
  }
  if (path !== undefined) {
    configuredSocketPath = path;
  }
}

export function getSocketTransportConfig() {
  return {
    url: configuredSocketUrl,
    path: configuredSocketPath
  };
}

export function attachSocketAuthRecovery(socket, onRefreshSession) {
  if (!socket || typeof socket.on !== 'function') return () => {};
  let lastAttemptAt = 0;

  async function handleConnectError(err) {
    const code = err?.data?.code || '';
    const message = String(err?.message || '').toLowerCase();
    const isAuthError =
      code === 'UNAUTHENTICATED' ||
      message.includes('unauthorized') ||
      message.includes('authentication') ||
      message.includes('expired') ||
      message.includes('invalid');

    if (!isAuthError) return;
    const now = Date.now();
    if (now - lastAttemptAt < 4000) return;
    lastAttemptAt = now;

    try {
      if (!authRefreshInFlight) {
        authRefreshInFlight = (
          typeof onRefreshSession === 'function' ? onRefreshSession() : requestSessionRefresh()
        ).finally(() => {
          authRefreshInFlight = null;
        });
      }
      await authRefreshInFlight;
      if (getAccessToken() && !socket.connected) {
        socket.connect();
      }
    } catch {
      // Auth failure handler handles expired session UI cleanly
    }
  }

  socket.on('connect_error', handleConnectError);
  return () => socket.off('connect_error', handleConnectError);
}

export function createCampusConnectSocket({ onRefreshSession } = {}) {
  const options = {
    path: configuredSocketPath,
    autoConnect: true,
    withCredentials: true,
    transports: ['websocket', 'polling'],
    auth: (cb) => {
      cb({ token: getAccessToken() || '' });
    }
  };

  const socket = configuredSocketUrl ? io(configuredSocketUrl, options) : io(options);
  attachSocketAuthRecovery(socket, onRefreshSession);
  return socket;
}

export function acquireSharedCampusConnectSocket({ userId, onRefreshSession } = {}) {
  if (sharedReleaseTimer) {
    clearTimeout(sharedReleaseTimer);
    sharedReleaseTimer = null;
  }

  if (sharedSocketEntry && sharedSocketEntry.userId === userId) {
    sharedSocketEntry.refCount += 1;
    if (getAccessToken() && !sharedSocketEntry.socket.connected) {
      sharedSocketEntry.socket.connect();
    }
    return sharedSocketEntry.socket;
  }

  if (sharedSocketEntry) {
    try {
      sharedSocketEntry.socket.disconnect();
    } catch {
      // ignore
    }
    sharedSocketEntry = null;
  }

  const socket = createCampusConnectSocket({ onRefreshSession });
  sharedSocketEntry = {
    userId: userId || null,
    socket,
    refCount: 1
  };
  return socket;
}

export function releaseSharedCampusConnectSocket({ force = false } = {}) {
  if (!sharedSocketEntry) return;
  sharedSocketEntry.refCount = Math.max(0, sharedSocketEntry.refCount - 1);

  if (force) {
    if (sharedReleaseTimer) {
      clearTimeout(sharedReleaseTimer);
      sharedReleaseTimer = null;
    }
    try {
      sharedSocketEntry.socket.disconnect();
    } catch {
      // ignore
    }
    sharedSocketEntry = null;
    return;
  }

  if (sharedSocketEntry.refCount === 0 && !sharedReleaseTimer) {
    sharedReleaseTimer = setTimeout(() => {
      sharedReleaseTimer = null;
      if (sharedSocketEntry && sharedSocketEntry.refCount === 0) {
        try {
          sharedSocketEntry.socket.disconnect();
        } catch {
          // ignore
        }
        sharedSocketEntry = null;
      }
    }, 150);
  }
}

export function getSharedCampusConnectSocket() {
  return sharedSocketEntry?.socket || null;
}

export function emitWithAck(socket, event, payload = {}) {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) {
      return reject(new Error('Real-time socket connection is currently offline'));
    }
    socket.emit(event, payload, (response) => {
      if (response?.ok) {
        return resolve(response.data);
      }
      return reject(new Error(response?.message || `Socket error on ${event}`));
    });
  });
}
