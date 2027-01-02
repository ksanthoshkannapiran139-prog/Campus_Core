import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const CLIENT_BASE_URL = new URL('../package.json', import.meta.url).href;
const DEDUPED_PACKAGES = new Set([
  'react',
  'react-dom',
  'react-router-dom',
  'lucide-react',
  'axios',
  'socket.io-client'
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const pkg = specifier.startsWith('@')
      ? specifier.split('/').slice(0, 2).join('/')
      : specifier.split('/')[0];
    if (DEDUPED_PACKAGES.has(pkg) && context.parentURL?.includes('/apps/campusconnect/')) {
      return nextResolve(specifier, { ...context, parentURL: CLIENT_BASE_URL });
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.jsx')) {
      const source = readFileSync(fileURLToPath(url), 'utf8');
      const { code } = esbuild.transformSync(source, {
        loader: 'jsx',
        jsx: 'automatic',
        format: 'esm'
      });
      return { format: 'module', source: code, shortCircuit: true };
    }
    return nextLoad(url, context);
  }
});

const { AuthContext } = await import('../src/context/AuthContext.jsx');
const { ProtectedRoute } = await import('../src/routes/ProtectedRoute.jsx');
const { Sidebar } = await import('../src/components/layout/Sidebar.jsx');
const {
  CampusConnectPage,
  EmbeddedCampusConnectWorkspace,
  establishEmbeddedCampusConnectSession,
  resetEmbeddedBootCache
} = await import('../src/pages/CampusConnectPage.jsx');
const { ACTIVE_ROLES, COMMUNICATION_ROUTE_ROLES, getCommunicationNavItemsForRole } = await import('../src/routes/navigation.js');
const { apiClient } = await import('../src/services/apiClient.js');
const {
  apiClient: ccApiClient,
  getApiBaseUrl: getCcApiBaseUrl,
  setAccessToken: setCcAccessToken
} = await import('../../apps/campusconnect/client/src/services/apiClient.js');
const { getSocketTransportConfig } = await import('../../apps/campusconnect/client/src/services/socketClient.js');
const { requestCampusConnectHandoff } = await import('../src/services/authService.js');
const { resolveNotificationTarget } = await import('../src/components/layout/NotificationCenter.jsx');

describe('CampusCore ↔ CampusConnect Same-Origin Dashboard & Auth Integration', () => {
  const originalAdapter = apiClient.defaults.adapter;
  const originalCcAdapter = ccApiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    ccApiClient.defaults.adapter = originalCcAdapter;
    setCcAccessToken(null);
    resetEmbeddedBootCache();
  });

  it('exposes internal /campusconnect navigation for all 6 roles, protects route, and avoids localhost:5174 redirects', () => {
    assert.deepEqual(COMMUNICATION_ROUTE_ROLES.campusconnect, ACTIVE_ROLES);

    for (const role of ACTIVE_ROLES) {
      assert.equal(getCommunicationNavItemsForRole(role).length, 1);
      const html = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(Sidebar, { role, roleLabel: role, onNavigate: () => {} })
        )
      );
      assert.match(html, /href="\/campusconnect"/);
      assert.doesNotMatch(html, /localhost:5174/);
    }

    assert.equal(getCommunicationNavItemsForRole('principal').length, 0);
    assert.equal(resolveNotificationTarget({ targetRoute: '/campusconnect' }, 'parent'), '/campusconnect');

    // Unauthenticated access redirects cleanly to /login via ProtectedRoute
    const unauthHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { user: null, loading: false } },
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/campusconnect'] },
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { roles: ACTIVE_ROLES }) },
              React.createElement(Route, { path: '/campusconnect', element: React.createElement(CampusConnectPage) })
            ),
            React.createElement(Route, { path: '/login', element: React.createElement('div', null, 'CampusCore Login') })
          )
        )
      )
    );
    assert.doesNotMatch(unauthHtml, /Connecting to CampusConnect/);

    // Authenticated user sees embedded CampusConnect loading/workspace container (never a second login screen)
    const authedLoadingHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { user: { id: 'u1', name: 'Dr. Ravi', role: 'staff' }, loading: false, logout: async () => {} } },
        React.createElement(MemoryRouter, null, React.createElement(CampusConnectPage))
      )
    );
    assert.match(authedLoadingHtml, /Connecting to CampusConnect/);
    assert.doesNotMatch(authedLoadingHtml, /Continue with CampusCore/);

    // Embedded workspace reuses WhatsApp Web-style 3-pane UI without duplicate Sign out
    const workspaceHtml = renderToStaticMarkup(
      React.createElement(EmbeddedCampusConnectWorkspace, {
        ccUser: { id: 'u1', name: 'Dr. Ravi', email: 'ravi@campuscore.test', role: 'staff' },
        preferences: { muteNotifications: false, showReadReceipts: true, showOnlineStatus: true },
        onSavePreferences: async () => ({}),
        onLogout: async () => {}
      })
    );
    assert.match(workspaceHtml, /CampusConnect/);
    assert.match(workspaceHtml, /Direct Messages|No conversations found/);
    assert.doesNotMatch(workspaceHtml, /Sign out/);
  });

  it('configures same-origin /campusconnect/api and /campusconnect/socket.io and exchanges identity seamlessly once', async () => {
    let coreHandoffCalls = 0;
    let ccExchangeCalls = 0;

    apiClient.defaults.adapter = async (config) => {
      assert.equal(config.url, '/auth/campusconnect-handoff');
      coreHandoffCalls += 1;
      return {
        status: 201,
        statusText: 'Created',
        headers: {},
        config,
        data: { success: true, data: { code: 'single-use-internal-code', expiresInSeconds: 60 } }
      };
    };

    ccApiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        const err = new Error('No cookie yet');
        err.response = { status: 401 };
        throw err;
      }
      if (config.url === '/auth/exchange') {
        ccExchangeCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              accessToken: 'cc-same-origin-jwt',
              user: { id: 'u1', name: 'Dr. Ravi', email: 'ravi@campuscore.test', role: 'staff' }
            }
          }
        };
      }
      if (config.url === '/auth/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              user: { id: 'u1', name: 'Dr. Ravi', role: 'staff' },
              preferences: { muteNotifications: false, showReadReceipts: true, showOnlineStatus: true }
            }
          }
        };
      }
      throw new Error(`Unexpected CC API call: ${config.url}`);
    };

    const user = { id: 'u1', name: 'Dr. Ravi', role: 'staff' };
    const [s1, s2] = await Promise.all([
      establishEmbeddedCampusConnectSession(user),
      establishEmbeddedCampusConnectSession(user)
    ]);

    assert.equal(s1.user.id, 'u1');
    assert.equal(s2.user.id, 'u1');
    assert.equal(coreHandoffCalls, 1);
    assert.equal(ccExchangeCalls, 1);
    assert.equal(getCcApiBaseUrl(), '/campusconnect/api');
    assert.deepEqual(getSocketTransportConfig(), { url: '', path: '/campusconnect/socket.io' });

    const directHandoff = await requestCampusConnectHandoff();
    assert.equal(directHandoff.code, 'single-use-internal-code');

    const ccPageSrc = readFileSync(new URL('../src/pages/CampusConnectPage.jsx', import.meta.url), 'utf8');
    assert.match(ccPageSrc, /ccUserRef\.current\?\.id === campusCoreUserId/);
    assert.match(ccPageSrc, /\[campusCoreUserId\]/);

    const layoutSrc = readFileSync(new URL('../src/components/layout/DashboardLayout.jsx', import.meta.url), 'utf8');
    assert.match(layoutSrc, /CampusConnectRealtimeProvider/);

    const rtCtxSrc = readFileSync(new URL('../src/context/CampusConnectRealtimeContext.jsx', import.meta.url), 'utf8');
    assert.match(rtCtxSrc, /call:incoming/);
    assert.match(rtCtxSrc, /call:incoming:ack/);
    assert.match(rtCtxSrc, /acquireSharedCampusConnectSocket/);
    assert.match(rtCtxSrc, /CallOverlay/);

    const vercelConfig = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
    assert.deepEqual(vercelConfig.rewrites, [{ source: '/(.*)', destination: '/index.html' }]);

    const envProd = readFileSync(new URL('../.env.production', import.meta.url), 'utf8');
    assert.match(envProd, /VITE_API_URL=https:\/\/campus-core-pd8c\.onrender\.com\/api/);
    assert.match(envProd, /VITE_CC_API_BASE=https:\/\/campus-core-1\.onrender\.com\/api/);
    assert.match(envProd, /VITE_CC_SAME_ORIGIN_SOCKET_URL=https:\/\/campus-core-1\.onrender\.com/);
    assert.match(envProd, /VITE_CC_SOCKET_PATH=\/socket\.io/);
    assert.doesNotMatch(envProd, /MONGO_URI|JWT_|TURN_CREDENTIAL|SECRET/);
  });
});
