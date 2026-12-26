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
const { CORE_ROUTE_ROLES, getCoreNavItemsForRole } = await import('../src/routes/navigation.js');
const { DataTable } = await import('../src/components/common/DataTable.jsx');
const { ModalForm } = await import('../src/components/common/ModalForm.jsx');
const { CsvImportModal } = await import('../src/components/common/CsvImportModal.jsx');
const { DepartmentsPage } = await import('../src/pages/core/DepartmentsPage.jsx');
const { CoursesPage } = await import('../src/pages/core/CoursesPage.jsx');
const { BatchesPage } = await import('../src/pages/core/BatchesPage.jsx');
const { SubjectsPage } = await import('../src/pages/core/SubjectsPage.jsx');
const { SectionsPage } = await import('../src/pages/core/SectionsPage.jsx');
const { StaffPage } = await import('../src/pages/core/StaffPage.jsx');
const { StudentsPage } = await import('../src/pages/core/StudentsPage.jsx');
const { ParentsPage } = await import('../src/pages/core/ParentsPage.jsx');
const { apiClient } = await import('../src/services/apiClient.js');
const { getDashboardSummary } = await import('../src/services/dashboardService.js');
const {
  departmentsApi,
  parentsApi,
  staffApi,
  studentsApi
} = await import('../src/services/coreService.js');

function renderWithAuth(role, element, initialEntry = '/') {
  return renderToStaticMarkup(
    React.createElement(
      AuthContext.Provider,
      {
        value: {
          user: { id: 'u1', name: 'Test User', email: 'test@campuscore.test', role },
          loading: false,
          login: async () => {},
          logout: async () => {}
        }
      },
      React.createElement(MemoryRouter, { initialEntries: [initialEntry] }, element)
    )
  );
}

describe('Step 4 Frontend Core Management UI & RBAC', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('renders six distinct role-specific Sidebar configurations and blocks principal', () => {
    const adminHtml = renderWithAuth(
      'admin',
      React.createElement(Sidebar, { role: 'admin', roleLabel: 'College Administrator', onLogout: () => {} })
    );
    assert.match(adminHtml, /Departments/);
    assert.match(adminHtml, /Classes &amp; Sections/);
    assert.match(adminHtml, /Parents/);
    assert.match(adminHtml, /Notifications/);
    assert.doesNotMatch(adminHtml, /User Management/);

    const hodHtml = renderWithAuth(
      'hod',
      React.createElement(Sidebar, { role: 'hod', roleLabel: 'Head of Department', onLogout: () => {} })
    );
    assert.match(hodHtml, /My Department/);
    assert.match(hodHtml, /Department Staff/);
    assert.match(hodHtml, /Department Students/);
    assert.match(hodHtml, /Examination Overview/);
    assert.match(hodHtml, /Department Results/);
    assert.doesNotMatch(hodHtml, /Courses/);
    assert.doesNotMatch(hodHtml, /Fees &amp; Invoices/);
    assert.doesNotMatch(hodHtml, /Marks &amp; Upload/);

    const staffHtml = renderWithAuth(
      'staff',
      React.createElement(Sidebar, { role: 'staff', roleLabel: 'Faculty', onLogout: () => {} })
    );
    assert.match(staffHtml, /My Subjects/);
    assert.match(staffHtml, /My Sections/);
    assert.match(staffHtml, /My Students/);
    assert.doesNotMatch(staffHtml, /Staff &amp; Faculty/);
    assert.doesNotMatch(staffHtml, /Parents/);
    assert.doesNotMatch(staffHtml, /Results &amp; SGPA/);

    const studentHtml = renderWithAuth(
      'student',
      React.createElement(Sidebar, { role: 'student', roleLabel: 'Student', onLogout: () => {} })
    );
    assert.match(studentHtml, /My Profile/);
    assert.match(studentHtml, /My Attendance/);
    assert.match(studentHtml, /My Fees/);
    assert.doesNotMatch(studentHtml, /Departments/);
    assert.doesNotMatch(studentHtml, /Staff &amp; Faculty/);

    const parentHtml = renderWithAuth(
      'parent',
      React.createElement(Sidebar, { role: 'parent', roleLabel: 'Parent', onLogout: () => {} })
    );
    assert.match(parentHtml, /My Children/);
    assert.match(parentHtml, /Fee Dues/);
    assert.doesNotMatch(parentHtml, /Departments/);
    assert.doesNotMatch(parentHtml, /Students/);

    const superAdminHtml = renderWithAuth(
      'super_admin',
      React.createElement(Sidebar, { role: 'super_admin', roleLabel: 'Super Administrator', onLogout: () => {} })
    );
    assert.match(superAdminHtml, /Dashboard/);
    assert.match(superAdminHtml, /User Management/);
    assert.match(superAdminHtml, /Audit Logs/);
    assert.match(superAdminHtml, /My Profile/);
    for (const forbidden of [
      /Departments/,
      /Courses/,
      /Batches/,
      /Subjects/,
      /Classes &amp; Sections/,
      /Staff &amp; Faculty/,
      /Students/,
      /Parents/,
      /Timetable/,
      /Attendance/,
      /Examinations/,
      /Marks &amp; Upload/,
      /Results &amp; SGPA/,
      /Academic Calendar/,
      /Fees &amp; Invoices/,
      /Notifications/
    ]) {
      assert.doesNotMatch(superAdminHtml, forbidden);
    }

    assert.equal(getCoreNavItemsForRole('super_admin').length, 0);
    assert.equal(getCoreNavItemsForRole('admin').length, 8);
    assert.equal(getCoreNavItemsForRole('hod').length, 5);
    assert.equal(getCoreNavItemsForRole('staff').length, 3);
    assert.equal(getCoreNavItemsForRole('student').length, 0);
    assert.equal(getCoreNavItemsForRole('parent').length, 1);
    assert.equal(getCoreNavItemsForRole('principal').length, 0);
  });

  it('enforces direct URL access restrictions via ProtectedRoute across restricted roles', () => {
    const studentOnDepts = renderWithAuth(
      'student',
      React.createElement(
        Routes,
        null,
        React.createElement(
          Route,
          { element: React.createElement(ProtectedRoute, { roles: CORE_ROUTE_ROLES.departments }) },
          React.createElement(Route, { path: '/core/departments', element: React.createElement(DepartmentsPage) })
        )
      ),
      '/core/departments'
    );
    assert.equal(studentOnDepts, '');

    const staffOnParents = renderWithAuth(
      'staff',
      React.createElement(
        Routes,
        null,
        React.createElement(
          Route,
          { element: React.createElement(ProtectedRoute, { roles: CORE_ROUTE_ROLES.parents }) },
          React.createElement(Route, { path: '/core/parents', element: React.createElement(ParentsPage) })
        )
      ),
      '/core/parents'
    );
    assert.equal(staffOnParents, '');

    const parentOnStaff = renderWithAuth(
      'parent',
      React.createElement(
        Routes,
        null,
        React.createElement(
          Route,
          { element: React.createElement(ProtectedRoute, { roles: CORE_ROUTE_ROLES.staff }) },
          React.createElement(Route, { path: '/core/staff', element: React.createElement(StaffPage) })
        )
      ),
      '/core/staff'
    );
    assert.equal(parentOnStaff, '');
  });

  it('renders all 8 Core Management pages with role-appropriate action controls', () => {
    const pages = [
      { comp: DepartmentsPage, heading: 'Departments', role: 'admin', expectBtn: 'Add department' },
      { comp: CoursesPage, heading: 'Courses', role: 'admin', expectBtn: 'Add course' },
      { comp: BatchesPage, heading: 'Batches', role: 'admin', expectBtn: 'Add batch' },
      { comp: SubjectsPage, heading: 'Subjects', role: 'hod', expectBtn: 'Add subject' },
      { comp: SectionsPage, heading: 'Classes &amp; Sections', role: 'hod', forbidBtn: 'Add section' },
      { comp: StaffPage, heading: 'Staff &amp; Faculty', role: 'admin', expectBtn: 'Import CSV' },
      { comp: StudentsPage, heading: 'Students', role: 'admin', expectBtn: 'Add student' },
      { comp: ParentsPage, heading: 'Parents &amp; Verified Mappings', role: 'admin', expectBtn: 'Add parent' }
    ];

    for (const p of pages) {
      const html = renderWithAuth(p.role, React.createElement(p.comp));
      assert.match(html, new RegExp(`<h1>${p.heading}</h1>`));
      if (p.expectBtn) {
        assert.match(html, new RegExp(p.expectBtn));
      }
      if (p.forbidBtn) {
        assert.doesNotMatch(html, new RegExp(p.forbidBtn));
      }
    }

    // Student & Parent self-view pages
    const studentSelf = renderWithAuth('student', React.createElement(StudentsPage));
    assert.match(studentSelf, /<h1>My Student Profile<\/h1>/);
    const parentSelf = renderWithAuth('parent', React.createElement(ParentsPage));
    assert.match(parentSelf, /<h1>Verified Linked Students<\/h1>/);
    const staffSelf = renderWithAuth('staff', React.createElement(StaffPage));
    assert.match(staffSelf, /<h1>My Faculty Profile<\/h1>/);
  });

  it('renders loading, error, empty, modal, and CSV import states cleanly', () => {
    const loadingHtml = renderToStaticMarkup(React.createElement(DataTable, { columns: [], rows: [], loading: true }));
    assert.match(loadingHtml, /Loading records/);

    const errHtml = renderToStaticMarkup(React.createElement(DataTable, { columns: [], rows: [], error: 'Network error', onRetry: () => {} }));
    assert.match(errHtml, /Network error/);
    assert.match(errHtml, /Try again/);

    const emptyHtml = renderToStaticMarkup(React.createElement(DataTable, { columns: [], rows: [], loading: false }));
    assert.match(emptyHtml, /No records found/);

    const modalHtml = renderToStaticMarkup(
      React.createElement(ModalForm, {
        open: true,
        title: 'Edit record',
        error: 'Validation failed',
        onClose: () => {},
        onSubmit: () => {}
      })
    );
    assert.match(modalHtml, /Validation failed/);
    assert.match(modalHtml, /Edit record/);

    const csvHtml = renderToStaticMarkup(
      React.createElement(CsvImportModal, {
        open: true,
        title: 'Import students CSV',
        requiredColumns: ['name', 'email'],
        onClose: () => {},
        onImport: async () => ({})
      })
    );
    assert.match(csvHtml, /name, email/);
  });

  it('integrates dashboardService and coreService cleanly with backend API contracts', async () => {
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ method: config.method, url: config.url, params: config.params });

      if (config.url === '/dashboard/summary') {
        return {
          status: 200,
          data: { success: true, data: { role: 'admin', metrics: [{ label: 'Departments', value: 4 }] } }
        };
      }
      if (config.url === '/departments') {
        return {
          status: 200,
          data: { success: true, data: { departments: [{ _id: 'd1', code: 'CSE', name: 'CS' }] }, meta: { total: 1, page: 1, totalPages: 1 } }
        };
      }
      if (config.url === '/staff/import') {
        return {
          status: 200,
          data: { success: true, data: { totalRows: 1, importedCount: 1, failedCount: 0, errors: [] } }
        };
      }
      if (config.url === '/students/export') {
        return { status: 200, data: 'rollNumber\r\nCS01' };
      }
      if (config.url === '/parents/p1/mappings/m1/verify') {
        return { status: 200, data: { success: true, data: { parent: { _id: 'p1' } } } };
      }

      throw new Error(`Unexpected call: ${config.url}`);
    };

    const dash = await getDashboardSummary();
    assert.equal(dash.metrics[0].value, 4);

    const deptList = await departmentsApi.list({ search: 'CS', page: 1, isActive: '' });
    assert.equal(deptList.items.length, 1);
    assert.equal(calls[1].params.isActive, undefined);

    const imp = await staffApi.importCsv('name,email\nA,a@b.c');
    assert.equal(imp.importedCount, 1);

    const exp = await studentsApi.exportCsv({ batch: 'b1' });
    assert.match(exp, /CS01/);

    const verified = await parentsApi.verifyMapping('p1', 'm1', { verificationStatus: 'verified' });
    assert.equal(verified._id, 'p1');
  });
});
