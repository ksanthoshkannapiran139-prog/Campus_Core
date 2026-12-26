import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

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
const { ProtectedRoute } = await import('../src/routes/ProtectedRoute.jsx');
const { ADMIN_ROUTE_ROLES } = await import('../src/routes/navigation.js');
const { ProfilePage } = await import('../src/pages/ProfilePage.jsx');
const { UsersPage } = await import('../src/pages/core/UsersPage.jsx');
const { AuditLogsPage } = await import('../src/pages/core/AuditLogsPage.jsx');
const { FeesPage } = await import('../src/pages/finance/FeesPage.jsx');

function renderWithAuth(role, element, initialEntry = '/') {
  return renderToStaticMarkup(
    React.createElement(
      AuthContext.Provider,
      {
        value: {
          user: { id: 'u1', name: 'Test User', email: 'test@campuscore.test', role, isActive: true },
          loading: false,
          login: async () => {},
          logout: async () => {},
          updateProfile: async () => {}
        }
      },
      React.createElement(MemoryRouter, { initialEntries: [initialEntry] }, element)
    )
  );
}

describe('Stage 5 Frontend Integration: Profile, Users, Audit Logs & Payment-Free Fees', () => {
  it('renders ProfilePage, UsersPage, AuditLogsPage, and payment-free FeesPage with strict role controls', () => {
    const profileHtml = renderWithAuth('staff', React.createElement(ProfilePage));
    assert.match(profileHtml, /My Profile &amp; Security/);
    assert.match(profileHtml, /Change Password/);

    const usersAdminHtml = renderWithAuth('admin', React.createElement(UsersPage));
    assert.match(usersAdminHtml, /User &amp; Role Management/);
    assert.match(usersAdminHtml, /Create user/);
    assert.doesNotMatch(usersAdminHtml, /value="principal"/);

    const auditHtml = renderWithAuth('admin', React.createElement(AuditLogsPage));
    assert.match(auditHtml, /Immutable Audit Logs/);

    const feesAdminHtml = renderWithAuth('admin', React.createElement(FeesPage));
    assert.match(feesAdminHtml, /Fees, Invoices &amp; Waivers/);
    assert.match(feesAdminHtml, /Issue Invoice/);
    assert.match(feesAdminHtml, /Bulk Issue Invoices/);

    const feesStudentHtml = renderWithAuth('student', React.createElement(FeesPage));
    assert.match(feesStudentHtml, /Fees, Invoices &amp; Waivers/);
    assert.doesNotMatch(feesStudentHtml, /Issue Invoice/);
    assert.doesNotMatch(feesStudentHtml, /Razorpay|Stripe|Pay Now|Checkout/i);
  });

  it('blocks unauthorized roles from User Management and Audit Logs routes', () => {
    for (const blockedRole of ['hod', 'staff', 'student', 'parent']) {
      const blockedUsers = renderWithAuth(
        blockedRole,
        React.createElement(
          Routes,
          null,
          React.createElement(
            Route,
            { element: React.createElement(ProtectedRoute, { roles: ADMIN_ROUTE_ROLES.users }) },
            React.createElement(Route, { path: '/admin/users', element: React.createElement(UsersPage) })
          )
        ),
        '/admin/users'
      );
      assert.equal(blockedUsers, '');

      const blockedAudit = renderWithAuth(
        blockedRole,
        React.createElement(
          Routes,
          null,
          React.createElement(
            Route,
            { element: React.createElement(ProtectedRoute, { roles: ADMIN_ROUTE_ROLES.auditLogs }) },
            React.createElement(Route, { path: '/admin/audit-logs', element: React.createElement(AuditLogsPage) })
          )
        ),
        '/admin/audit-logs'
      );
      assert.equal(blockedAudit, '');
    }
  });
});
