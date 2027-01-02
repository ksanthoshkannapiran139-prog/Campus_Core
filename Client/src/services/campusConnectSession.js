import { requestCampusConnectHandoff } from './authService.js';
import {
  getAccessToken as getCcAccessToken,
  setAccessToken as setCcAccessToken,
  setApiBaseUrl as setCcApiBaseUrl
} from '../../../apps/campusconnect/client/src/services/apiClient.js';
import { ccAuthApi } from '../../../apps/campusconnect/client/src/services/ccService.js';
import {
  configureSocketTransport,
  releaseSharedCampusConnectSocket
} from '../../../apps/campusconnect/client/src/services/socketClient.js';

export const DEFAULT_CC_PREFERENCES = {
  muteNotifications: false,
  showReadReceipts: true,
  showOnlineStatus: true,
  desktopAlerts: true
};

const embeddedBootPromises = new Map();

export function configureSameOriginCampusConnectTransport() {
  const apiBase = (import.meta.env?.VITE_CC_API_BASE || '/campusconnect/api').trim().replace(/\/+$/, '');
  const socketUrl = (import.meta.env?.VITE_CC_SAME_ORIGIN_SOCKET_URL || '').trim().replace(/\/+$/, '');
  const socketPath = (import.meta.env?.VITE_CC_SOCKET_PATH || '/campusconnect/socket.io').trim() || '/campusconnect/socket.io';

  setCcApiBaseUrl(apiBase || '/campusconnect/api');
  configureSocketTransport({
    url: socketUrl,
    path: socketPath
  });
}

export async function clearEmbeddedCampusConnectSession() {
  embeddedBootPromises.clear();
  releaseSharedCampusConnectSocket({ force: true });
  try {
    configureSameOriginCampusConnectTransport();
    await ccAuthApi.logout();
  } catch {
    // Best-effort revocation if CampusConnect server is offline
  } finally {
    setCcAccessToken(null);
  }
}

export function resetEmbeddedBootCache() {
  embeddedBootPromises.clear();
}

export async function establishEmbeddedCampusConnectSession(campusCoreUser) {
  const userId = campusCoreUser?.id?.toString();
  if (!userId) {
    throw new Error('CampusCore session is required before opening CampusConnect.');
  }

  configureSameOriginCampusConnectTransport();

  if (embeddedBootPromises.has(userId)) {
    return embeddedBootPromises.get(userId);
  }

  const promise = (async () => {
    if (getCcAccessToken()) {
      try {
        const me = await ccAuthApi.getMe();
        if (me?.user?.id === userId) {
          return {
            user: me.user,
            preferences: me.preferences || DEFAULT_CC_PREFERENCES
          };
        }
      } catch {
        setCcAccessToken(null);
      }
    }

    try {
      const refreshed = await ccAuthApi.refreshSession();
      if (refreshed?.user?.id === userId && refreshed?.accessToken) {
        setCcAccessToken(refreshed.accessToken);
        const me = await ccAuthApi.getMe().catch(() => null);
        return {
          user: refreshed.user,
          preferences: me?.preferences || DEFAULT_CC_PREFERENCES
        };
      }
    } catch {
      // No isolated CampusConnect cookie yet — issue silent single-use handoff
    }

    const { code } = await requestCampusConnectHandoff();
    const exchanged = await ccAuthApi.exchangeHandoff(code);
    setCcAccessToken(exchanged.accessToken);
    const me = await ccAuthApi.getMe().catch(() => null);
    return {
      user: exchanged.user,
      preferences: me?.preferences || DEFAULT_CC_PREFERENCES
    };
  })().catch((error) => {
    embeddedBootPromises.delete(userId);
    throw error;
  });

  embeddedBootPromises.set(userId, promise);
  return promise;
}
