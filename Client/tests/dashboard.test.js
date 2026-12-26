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
const { DashboardPage } = await import('../src/pages/DashboardPage.jsx');
const { ProtectedRoute } = await import('../src/routes/ProtectedRoute.jsx');
const { RoleDashboard } = await import('../src/routes/RoleDashboard.jsx');
const { Navigate } = await import('react-router-dom');

const EXPECTED_DASHBOARDS = [
  {
    role: 'super_admin',
    path: 'super-admin',
    title: 'Super Administrator overview',
    cards: ['College administration', 'User management', 'System overview', 'Audit logs']
  },
  {
    role: 'admin',
    path: 'admin',
    title: 'College administration overview',
    cards: ['College operations', 'Departments', 'Users', 'Recent activity']
  },
  {
    role: 'hod',
    path: 'hod',
    title: 'Department overview',
    cards: ['Department students', 'Faculty', 'Department attendance', 'Subject performance']
  },
  {
    role: 'staff',
    path: 'staff',
    title: 'Faculty workspace',
    cards: ['Assigned classes', 'Attendance entry', 'Timetable', 'Student information']
  },
  {
    role: 'student',
    path: 'student',
    title: 'Student dashboard',
    cards: ['Attendance', 'Timetable', 'Examination results', 'Fees']
  },
  {
    role: 'parent',
    path: 'parent',
    title: 'Parent portal',
    cards: ['Linked students', 'Attendance', 'Results', 'Fee status']
  }
];

describe('Frontend 7-role DashboardPage & ProtectedRoute rendering', () => {
  for (const spec of EXPECTED_DASHBOARDS) {
    it(`renders correct title and 4 summary cards for role ${spec.role}`, () => {
      const html = renderToStaticMarkup(
        React.createElement(
          AuthContext.Provider,
          {
            value: {
              user: { id: '1', name: 'Test User', email: 'test@campuscore.test', role: spec.role },
              loading: false,
              login: async () => {},
              logout: async () => {}
            }
          },
          React.createElement(
            MemoryRouter,
            { initialEntries: [`/dashboard/${spec.path}`] },
            React.createElement(
              Routes,
              null,
              React.createElement(
                Route,
                { element: React.createElement(ProtectedRoute, { roles: [spec.role] }) },
                React.createElement(Route, {
                  path: `/dashboard/${spec.path}`,
                  element: React.createElement(DashboardPage)
                })
              )
            )
          )
        )
      );

      assert.match(html, new RegExp(`<h1>${spec.title}</h1>`));
      for (const card of spec.cards) {
        assert.match(html, new RegExp(`<span>${card}</span>`));
      }
    });
  }

  it('ProtectedRoute blocks mismatched role and does not render protected dashboard', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        {
          value: {
            user: { id: '1', name: 'Student', role: 'student' },
            loading: false
          }
        },
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/dashboard/admin'] },
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { roles: ['admin'] }) },
              React.createElement(Route, {
                path: '/dashboard/admin',
                element: React.createElement(DashboardPage)
              })
            )
          )
        )
      )
    );

    assert.equal(html, '');
  });

  it('ProtectedRoute blocks discontinued principal role and RoleDashboard redirects principal to login', () => {
    const blocked = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        {
          value: {
            user: { id: '1', name: 'Discontinued', role: 'principal' },
            loading: false
          }
        },
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/dashboard/admin'] },
          React.createElement(
            Routes,
            null,
            React.createElement(
              Route,
              { element: React.createElement(ProtectedRoute, { roles: ['admin'] }) },
              React.createElement(Route, {
                path: '/dashboard/admin',
                element: React.createElement(DashboardPage)
              })
            )
          )
        )
      )
    );
    assert.equal(blocked, '');

    let capturedElement = null;
    const Capture = () => {
      capturedElement = RoleDashboard();
      return null;
    };
    renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { user: { id: '1', name: 'Prin', role: 'principal' }, loading: false } },
        React.createElement(Capture)
      )
    );
    assert.equal(capturedElement?.type, Navigate);
    assert.equal(capturedElement?.props?.to, '/login');
  });

  it('RoleDashboard maps each active role to its corresponding dashboard route', () => {
    for (const spec of EXPECTED_DASHBOARDS) {
      let capturedElement = null;
      const Capture = () => {
        capturedElement = RoleDashboard();
        return null;
      };
      renderToStaticMarkup(
        React.createElement(
          AuthContext.Provider,
          {
            value: {
              user: { id: '1', name: 'User', role: spec.role },
              loading: false
            }
          },
          React.createElement(Capture)
        )
      );
      assert.equal(capturedElement?.type, Navigate);
      assert.equal(capturedElement?.props?.to, `/dashboard/${spec.path}`);
      assert.equal(capturedElement?.props?.replace, true);
    }
  });
});
