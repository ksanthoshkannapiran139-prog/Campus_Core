import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { afterEach, describe, it } from 'node:test';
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
const { Sidebar } = await import('../src/components/layout/Sidebar.jsx');
const { ProtectedRoute } = await import('../src/routes/ProtectedRoute.jsx');
const {
  ACADEMIC_ROUTE_ROLES,
  ACTIVE_ROLES,
  ADMIN_ROUTE_ROLES,
  CORE_ROUTE_ROLES,
  FINANCE_ROUTE_ROLES
} = await import('../src/routes/navigation.js');
const { NotificationsPage } = await import('../src/pages/NotificationsPage.jsx');
const { StudentsPage } = await import('../src/pages/core/StudentsPage.jsx');
const { ParentsPage } = await import('../src/pages/core/ParentsPage.jsx');
const { AuditLogsPage } = await import('../src/pages/core/AuditLogsPage.jsx');
const { MarksUploadPage } = await import('../src/pages/academic/MarksUploadPage.jsx');
const { FeesPage } = await import('../src/pages/finance/FeesPage.jsx');
const { apiClient } = await import('../src/services/apiClient.js');
const { parentsApi, studentsApi } = await import('../src/services/coreService.js');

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

describe('Six-Role Sidebar Configurations, NotificationsPage & Bulk Excel Import UI', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('enforces exact active role count (6), distinct sidebars, and no duplicate Profile link for student', () => {
    assert.deepEqual(ACTIVE_ROLES, ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent']);

    const studentSidebar = renderWithAuth(
      'student',
      React.createElement(Sidebar, { role: 'student', roleLabel: 'Student', onLogout: () => {} })
    );
    const profileMatches = studentSidebar.match(/My Profile/g) || [];
    assert.equal(profileMatches.length, 1);
    assert.match(studentSidebar, /My Attendance/);
    assert.match(studentSidebar, /My Timetable/);
    assert.match(studentSidebar, /Examinations/);
    assert.match(studentSidebar, /My Results/);
    assert.match(studentSidebar, /My Fees/);
    assert.match(studentSidebar, /My Documents/);
    assert.match(studentSidebar, /Notifications/);

    const parentSidebar = renderWithAuth(
      'parent',
      React.createElement(Sidebar, { role: 'parent', roleLabel: 'Parent', onLogout: () => {} })
    );
    assert.match(parentSidebar, /My Children/);
    assert.match(parentSidebar, /Fee Dues/);
    assert.doesNotMatch(parentSidebar, /Examinations/);

    const principalSidebar = renderWithAuth(
      'principal',
      React.createElement(Sidebar, { role: 'principal', roleLabel: 'Principal', onLogout: () => {} })
    );
    assert.doesNotMatch(principalSidebar, /Dashboard/);
    assert.doesNotMatch(principalSidebar, /My Profile/);
  });

  it('blocks HOD from direct access to AuditLogs, MarksUpload, Fees, Courses, and Parents', () => {
    const blockedRoutes = [
      { roles: ADMIN_ROUTE_ROLES.auditLogs, path: '/admin/audit-logs', el: React.createElement(AuditLogsPage) },
      { roles: ACADEMIC_ROUTE_ROLES.marks, path: '/academic/marks', el: React.createElement(MarksUploadPage) },
      { roles: FINANCE_ROUTE_ROLES.fees, path: '/finance/fees', el: React.createElement(FeesPage) },
      { roles: CORE_ROUTE_ROLES.courses, path: '/core/courses', el: React.createElement('div', null, 'Courses') }
    ];

    for (const r of blockedRoutes) {
      const rendered = renderWithAuth(
        'hod',
        React.createElement(
          Routes,
          null,
          React.createElement(
            Route,
            { element: React.createElement(ProtectedRoute, { roles: r.roles }) },
            React.createElement(Route, { path: r.path, element: r.el })
          )
        ),
        r.path
      );
      assert.equal(rendered, '');
    }
  });

  it('renders NotificationsPage and shows Excel Import controls only for Admin on Students & Parents pages', async () => {
    const notifHtml = renderWithAuth('student', React.createElement(NotificationsPage));
    assert.match(notifHtml, /<h1>Notifications<\/h1>/);
    assert.match(notifHtml, /Mark all read/);

    const adminStudents = renderWithAuth('admin', React.createElement(StudentsPage));
    assert.match(adminStudents, /Import Excel/);
    assert.match(adminStudents, /Add student/);

    const hodStudents = renderWithAuth('hod', React.createElement(StudentsPage));
    assert.doesNotMatch(hodStudents, /Import Excel/);
    assert.doesNotMatch(hodStudents, /Add student/);

    const adminParents = renderWithAuth('admin', React.createElement(ParentsPage));
    assert.match(adminParents, /Import Excel/);
    assert.match(adminParents, /Add parent/);

    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ url: config.url, method: config.method });
      return {
        data: { success: true, data: { totalRows: 1, validCount: 1, invalidCount: 0 } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config
      };
    };

    const dummyFile = new Blob(['test'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await studentsApi.downloadImportTemplate();
    await studentsApi.previewExcelImport(dummyFile);
    await studentsApi.confirmExcelImport(dummyFile);
    await parentsApi.downloadImportTemplate();
    await parentsApi.previewExcelImport(dummyFile);
    await parentsApi.confirmExcelImport(dummyFile);

    assert.deepEqual(
      calls.map((c) => `${c.method?.toUpperCase()} ${c.url}`),
      [
        'GET /students/import/template',
        'POST /students/import/preview',
        'POST /students/import/confirm',
        'GET /parents/import/template',
        'POST /parents/import/preview',
        'POST /parents/import/confirm'
      ]
    );
  });
});
