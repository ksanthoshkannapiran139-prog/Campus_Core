import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

registerHooks({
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
const { SuperAdminAnalytics } = await import('../src/components/analytics/SuperAdminAnalytics.jsx');
const { DashboardPage } = await import('../src/pages/DashboardPage.jsx');
const { UsersPage, computeDropdownPosition } = await import('../src/pages/core/UsersPage.jsx');
const { getSuperAdminAnalytics } = await import('../src/services/dashboardService.js');
const { usersApi } = await import('../src/services/userService.js');
const { apiClient } = await import('../src/services/apiClient.js');

function renderWithAuth(role, element, initialEntry = '/') {
  return renderToStaticMarkup(
    React.createElement(
      AuthContext.Provider,
      {
        value: {
          user: { id: 'u1', name: 'Test User', email: 'test@campuscore.test', role, isActive: true },
          loading: false,
          login: async () => {},
          logout: async () => {}
        }
      },
      React.createElement(MemoryRouter, { initialEntries: [initialEntry] }, element)
    )
  );
}

describe('Stage 6 Frontend: Super Admin Analytics & User Three-Dot Menu', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('calls Super Admin analytics and user permanent delete endpoints cleanly', async () => {
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ method: config.method, url: config.url, params: config.params });
      if (config.url === '/dashboard/super-admin/analytics') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { range: '7d', userGrowth: [] } }
        };
      }
      if (config.url === '/users/u99' && config.method === 'delete') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { deletedId: 'u99' } }
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    const analytics = await getSuperAdminAnalytics('7d');
    assert.equal(analytics.range, '7d');

    const del = await usersApi.remove('u99');
    assert.equal(del.deletedId, 'u99');
    assert.equal(calls.length, 2);
  });

  it('renders Super Admin date range controls and quick actions only for super_admin', () => {
    const analyticsHtml = renderWithAuth('super_admin', React.createElement(SuperAdminAnalytics));
    assert.match(analyticsHtml, /Last 7 days/);
    assert.match(analyticsHtml, /Last 30 days/);
    assert.match(analyticsHtml, /Last 90 days/);
    assert.match(analyticsHtml, /All time/);
    assert.match(analyticsHtml, /Create User/);
    assert.match(analyticsHtml, /Manage Users/);
    assert.match(analyticsHtml, /View Audit Logs/);

    const superDashHtml = renderWithAuth('super_admin', React.createElement(DashboardPage));
    assert.match(superDashHtml, /Analytics date range filter/);

    const adminDashHtml = renderWithAuth('admin', React.createElement(DashboardPage));
    assert.doesNotMatch(adminDashHtml, /Analytics date range filter/);
  });

  it('excludes discontinued principal role from UsersPage creation dropdown and enables actions for Admin/Super Admin', () => {
    const adminHtml = renderWithAuth('admin', React.createElement(UsersPage));
    assert.match(adminHtml, /Create user/);
    assert.doesNotMatch(adminHtml, /value="principal"/);

    const superHtml = renderWithAuth('super_admin', React.createElement(UsersPage));
    assert.match(superHtml, /Create user/);
    assert.doesNotMatch(superHtml, /value="principal"/);
  });

  it('positions the three-dot dropdown cleanly within viewport bounds and enforces vertical CSS rules', () => {
    const viewport = { width: 1280, height: 720 };

    // Normal mid-table row: opens below trigger, right-aligned
    const midPos = computeDropdownPosition(
      { top: 240, bottom: 272, left: 1120, right: 1152 },
      viewport
    );
    assert.equal(midPos.top, 278);
    assert.equal(midPos.left, 956);

    // Bottom-edge row: flips cleanly above trigger so it stays inside viewport
    const bottomPos = computeDropdownPosition(
      { top: 660, bottom: 692, left: 1120, right: 1152 },
      viewport
    );
    assert.equal(bottomPos.top, 498);

    // Narrow mobile right-edge / left-edge clamping
    const narrowPos = computeDropdownPosition(
      { top: 100, bottom: 132, left: 12, right: 44 },
      { width: 360, height: 640 }
    );
    assert.equal(narrowPos.left, 8);

    const css = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
    assert.match(css, /\.row-menu-dropdown\s*\{[^}]*position:\s*fixed/);
    assert.match(css, /\.row-menu-dropdown\s*\{[^}]*flex-direction:\s*column/);
    assert.match(css, /\.row-menu-dropdown\s*\{[^}]*z-index:\s*1000/);
    assert.match(css, /\.row-menu-item\.success/);
    assert.match(css, /\.row-menu-item\.warning/);
    assert.match(css, /\.row-menu-item\.danger/);
    assert.match(css, /\.row-menu-divider/);
  });
});
