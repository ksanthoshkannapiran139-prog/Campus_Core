import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  apiClient,
  getAccessToken,
  requestSessionRefresh,
  setAccessToken,
  setAuthHandlers
} from '../src/services/apiClient.js';
import { refreshSession } from '../src/services/authService.js';

describe('Frontend apiClient & authService single-flight refresh', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    setAccessToken(null);
    setAuthHandlers();
  });

  it('refreshes expired token on 401 and retries original request', async () => {
    setAccessToken('expired-token');
    let refreshCalls = 0;
    let protectedCalls = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              accessToken: 'fresh-token',
              user: { id: '1', role: 'admin', name: 'Admin' }
            }
          }
        };
      }

      if (config.url === '/protected-resource') {
        protectedCalls += 1;
        if (config.headers.Authorization === 'Bearer expired-token') {
          const err = new Error('Unauthorized');
          err.config = config;
          err.response = { status: 401, data: { message: 'Expired' }, headers: {}, config };
          throw err;
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { ok: true, auth: config.headers.Authorization }
        };
      }

      throw new Error(`Unexpected URL: ${config.url}`);
    };

    const res = await apiClient.get('/protected-resource');
    assert.equal(res.status, 200);
    assert.equal(res.data.auth, 'Bearer fresh-token');
    assert.equal(refreshCalls, 1);
    assert.equal(protectedCalls, 2);
    assert.equal(getAccessToken(), 'fresh-token');
  });

  it('deduplicates concurrent 401 requests into a single /auth/refresh call', async () => {
    setAccessToken('expired-token');
    let refreshCalls = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: { accessToken: 'shared-fresh-token', user: { id: '1', role: 'staff' } }
          }
        };
      }

      if (config.headers.Authorization === 'Bearer expired-token') {
        const err = new Error('Unauthorized');
        err.config = config;
        err.response = { status: 401, data: {}, headers: {}, config };
        throw err;
      }

      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { url: config.url, auth: config.headers.Authorization }
      };
    };

    const [r1, r2, r3] = await Promise.all([
      apiClient.get('/resource-a'),
      apiClient.get('/resource-b'),
      apiClient.get('/resource-c')
    ]);

    assert.equal(refreshCalls, 1);
    assert.equal(r1.data.auth, 'Bearer shared-fresh-token');
    assert.equal(r2.data.auth, 'Bearer shared-fresh-token');
    assert.equal(r3.data.auth, 'Bearer shared-fresh-token');
  });

  it('deduplicates concurrent startup refreshSession() calls (StrictMode reload) and restores session', async () => {
    let refreshCalls = 0;
    let refreshedCallbackCount = 0;

    setAuthHandlers({
      onSessionRefreshed: () => {
        refreshedCallbackCount += 1;
      }
    });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              accessToken: 'restored-student-token',
              user: { id: 'stu-1', role: 'student', name: 'Student' }
            }
          }
        };
      }
      throw new Error(`Unexpected URL: ${config.url}`);
    };

    const p1 = refreshSession();
    const p2 = refreshSession();
    assert.strictEqual(p1, p2);

    const [s1, s2] = await Promise.all([p1, p2]);
    assert.equal(refreshCalls, 1);
    assert.equal(refreshedCallbackCount, 1);
    assert.equal(s1.accessToken, 'restored-student-token');
    assert.equal(s2.user.role, 'student');
    assert.equal(getAccessToken(), 'restored-student-token');
  });

  it('shares the exact same in-flight promise between startup refreshSession() and 401 interceptor', async () => {
    setAccessToken('stale-token');
    let refreshCalls = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              accessToken: 'unified-fresh-token',
              user: { id: 'stu-1', role: 'student', name: 'Student' }
            }
          }
        };
      }

      if (config.url === '/auth/profile') {
        if (config.headers.Authorization === 'Bearer stale-token') {
          const err = new Error('Unauthorized');
          err.config = config;
          err.response = { status: 401, data: {}, headers: {}, config };
          throw err;
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { auth: config.headers.Authorization } }
        };
      }

      throw new Error(`Unexpected URL: ${config.url}`);
    };

    const startupPromise = refreshSession();
    const apiPromise = apiClient.get('/auth/profile');
    assert.strictEqual(requestSessionRefresh(), startupPromise);

    const [session, profileRes] = await Promise.all([startupPromise, apiPromise]);
    assert.equal(refreshCalls, 1);
    assert.equal(session.accessToken, 'unified-fresh-token');
    assert.equal(profileRes.data.data.auth, 'Bearer unified-fresh-token');
  });

  it('clears refreshPromise in finally after failure so subsequent refresh attempts can succeed', async () => {
    setAccessToken('expired-token');
    let authFailureCount = 0;
    let refreshCalls = 0;
    let shouldFail = true;

    setAuthHandlers({
      onAuthFailure: () => {
        authFailureCount += 1;
      }
    });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
        if (shouldFail) {
          const err = new Error('Refresh expired');
          err.config = config;
          err.response = { status: 401, data: {}, headers: {}, config };
          throw err;
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: { accessToken: 'recovered-token', user: { id: '1', role: 'student' } }
          }
        };
      }

      const err = new Error('Unauthorized');
      err.config = config;
      err.response = { status: 401, data: {}, headers: {}, config };
      throw err;
    };

    await assert.rejects(() => apiClient.get('/protected-resource'), (err) => err.response?.status === 401);
    assert.equal(refreshCalls, 1);
    assert.equal(authFailureCount, 1);
    assert.equal(getAccessToken(), null);

    // Subsequent refresh call must not be stuck on the rejected promise
    shouldFail = false;
    const recovered = await refreshSession();
    assert.equal(refreshCalls, 2);
    assert.equal(recovered.accessToken, 'recovered-token');
    assert.equal(getAccessToken(), 'recovered-token');
  });

  it('prevents stale failed refresh or unmounted cleanup from clearing newer valid token/handlers', async () => {
    let newerFailureCalls = 0;
    const oldCleanup = setAuthHandlers({ onAuthFailure: () => {} });
    setAuthHandlers({
      onAuthFailure: () => {
        newerFailureCalls += 1;
      }
    });
    // Calling oldCleanup must not remove the newer handler
    oldCleanup();

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        await new Promise((r) => setTimeout(r, 25));
        const err = new Error('Old refresh failed');
        err.config = config;
        err.response = { status: 401, data: {}, headers: {}, config };
        throw err;
      }
      throw new Error(`Unexpected URL: ${config.url}`);
    };

    const staleRefresh = refreshSession();
    // Newer login completes while stale refresh is still in-flight
    setAccessToken('newer-valid-login-token');

    await assert.rejects(() => staleRefresh);
    assert.equal(getAccessToken(), 'newer-valid-login-token');
    assert.equal(newerFailureCalls, 0);
  });

  it('skips refresh when /auth/login returns 401', async () => {
    let refreshCalls = 0;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
      }
      const err = new Error('Invalid credentials');
      err.config = config;
      err.response = { status: 401, data: {}, headers: {}, config };
      throw err;
    };

    await assert.rejects(() => apiClient.post('/auth/login', { email: 'a@b.com', password: 'wrong' }));
    assert.equal(refreshCalls, 0);
  });
});
