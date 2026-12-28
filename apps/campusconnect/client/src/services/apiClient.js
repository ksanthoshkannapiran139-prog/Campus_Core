import axios from 'axios';

export const apiClient = axios.create({
  baseURL: import.meta.env?.VITE_CC_API_URL || 'http://localhost:5200/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' }
});

export function setApiBaseUrl(baseURL) {
  if (baseURL) {
    apiClient.defaults.baseURL = baseURL;
  }
}

export function getApiBaseUrl() {
  return apiClient.defaults.baseURL;
}

let accessToken = null;
let tokenGeneration = 0;
let refreshPromise = null;
let authFailureHandler = null;
let sessionRefreshedHandler = null;

const AUTH_BYPASS_PATHS = ['/auth/exchange', '/auth/refresh', '/auth/logout'];

export function setAccessToken(token) {
  accessToken = token;
  tokenGeneration += 1;
}

export function getAccessToken() {
  return accessToken;
}

export function setAuthHandlers({ onAuthFailure, onSessionRefreshed } = {}) {
  const nextFailure = onAuthFailure || null;
  const nextRefresh = onSessionRefreshed || null;
  authFailureHandler = nextFailure;
  sessionRefreshedHandler = nextRefresh;

  return () => {
    if (authFailureHandler === nextFailure) authFailureHandler = null;
    if (sessionRefreshedHandler === nextRefresh) sessionRefreshedHandler = null;
  };
}

function shouldSkipRefresh(config) {
  if (!config || config._retry || config._skipAuthRefresh) return true;
  const url = config.url || '';
  return AUTH_BYPASS_PATHS.some((path) => url.endsWith(path) || url.includes(`${path}?`));
}

export function requestSessionRefresh() {
  if (!refreshPromise) {
    const startGen = tokenGeneration;
    refreshPromise = apiClient
      .post('/auth/refresh', {}, { _skipAuthRefresh: true })
      .then((res) => {
        const session = res.data.data;
        if (tokenGeneration === startGen) {
          setAccessToken(session.accessToken);
          sessionRefreshedHandler?.(session);
        }
        return session;
      })
      .catch((error) => {
        if (tokenGeneration === startGen) {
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
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status !== 401 || shouldSkipRefresh(original)) {
      return Promise.reject(error);
    }
    original._retry = true;
    try {
      const session = await requestSessionRefresh();
      original.headers = original.headers || {};
      original.headers.Authorization = `Bearer ${session.accessToken}`;
      return apiClient(original);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  }
);
