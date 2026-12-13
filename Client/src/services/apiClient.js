import axios from 'axios';

export const apiClient = axios.create({
  baseURL: import.meta.env?.VITE_API_URL || 'http://localhost:5000/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' }
});

let accessToken = null;
let tokenGeneration = 0;
let refreshPromise = null;
let authFailureHandler = null;
let sessionRefreshedHandler = null;

const AUTH_BYPASS_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

export function setAccessToken(token) {
  accessToken = token;
  tokenGeneration += 1;
}

export function getAccessToken() {
  return accessToken;
}

export function setAuthHandlers({ onAuthFailure, onSessionRefreshed } = {}) {
  const nextFailureHandler = onAuthFailure || null;
  const nextRefreshHandler = onSessionRefreshed || null;

  authFailureHandler = nextFailureHandler;
  sessionRefreshedHandler = nextRefreshHandler;

  return () => {
    if (authFailureHandler === nextFailureHandler) {
      authFailureHandler = null;
    }
    if (sessionRefreshedHandler === nextRefreshHandler) {
      sessionRefreshedHandler = null;
    }
  };
}

function shouldSkipRefresh(requestConfig) {
  if (!requestConfig || requestConfig._retry || requestConfig._skipAuthRefresh) {
    return true;
  }
  const url = requestConfig.url || '';
  return AUTH_BYPASS_PATHS.some((path) => url.endsWith(path) || url.includes(`${path}?`));
}

export function requestSessionRefresh() {
  if (!refreshPromise) {
    const startGeneration = tokenGeneration;

    refreshPromise = apiClient
      .post('/auth/refresh', {}, { _skipAuthRefresh: true })
      .then((response) => {
        const session = response.data.data;
        if (tokenGeneration === startGeneration) {
          setAccessToken(session.accessToken);
          sessionRefreshedHandler?.(session);
        }
        return session;
      })
      .catch((error) => {
        if (tokenGeneration === startGeneration) {
          setAccessToken(null);
          authFailureHandler?.();
        }
        throw error;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

apiClient.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status !== 401 || shouldSkipRefresh(originalRequest)) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      const session = await requestSessionRefresh();
      originalRequest.headers = originalRequest.headers || {};
      originalRequest.headers.Authorization = `Bearer ${session.accessToken}`;
      return apiClient(originalRequest);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  }
);
