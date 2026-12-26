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
const { ACADEMIC_ROUTE_ROLES, getAcademicNavItemsForRole } = await import('../src/routes/navigation.js');
const { TimetablePage } = await import('../src/pages/academic/TimetablePage.jsx');
const { AttendancePage } = await import('../src/pages/academic/AttendancePage.jsx');
const { ExaminationsPage } = await import('../src/pages/academic/ExaminationsPage.jsx');
const { MarksUploadPage } = await import('../src/pages/academic/MarksUploadPage.jsx');
const { ResultsPage } = await import('../src/pages/academic/ResultsPage.jsx');
const { AcademicCalendarPage } = await import('../src/pages/academic/AcademicCalendarPage.jsx');
const { apiClient } = await import('../src/services/apiClient.js');
const {
  attendanceApi,
  calendarApi,
  examinationsApi,
  resultsApi,
  timetablesApi
} = await import('../src/services/academicService.js');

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

describe('Step 5 Frontend Academic Management UI & Permissions', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('renders role-filtered Academic Management Sidebar items and restricts Marks/Examinations/Results routes', () => {
    const staffSidebar = renderWithAuth(
      'staff',
      React.createElement(Sidebar, { role: 'staff', roleLabel: 'Faculty', onLogout: () => {} })
    );
    assert.match(staffSidebar, /Timetable/);
    assert.match(staffSidebar, /Attendance/);
    assert.match(staffSidebar, /Marks &amp; Upload/);
    assert.doesNotMatch(staffSidebar, /Results &amp; SGPA/);

    const studentSidebar = renderWithAuth(
      'student',
      React.createElement(Sidebar, { role: 'student', roleLabel: 'Student', onLogout: () => {} })
    );
    assert.match(studentSidebar, /My Timetable/);
    assert.match(studentSidebar, /My Attendance/);
    assert.match(studentSidebar, /My Results/);
    assert.doesNotMatch(studentSidebar, /Marks &amp; Upload/);

    assert.equal(getAcademicNavItemsForRole('super_admin').length, 0);
    assert.equal(getAcademicNavItemsForRole('admin').length, 6);
    assert.equal(getAcademicNavItemsForRole('hod').length, 4);
    assert.equal(getAcademicNavItemsForRole('staff').length, 3);
    assert.equal(getAcademicNavItemsForRole('student').length, 4);
    assert.equal(getAcademicNavItemsForRole('parent').length, 3);
    assert.equal(getAcademicNavItemsForRole('principal').length, 0);

    const studentDirectMarks = renderWithAuth(
      'student',
      React.createElement(
        Routes,
        null,
        React.createElement(
          Route,
          { element: React.createElement(ProtectedRoute, { roles: ACADEMIC_ROUTE_ROLES.marks }) },
          React.createElement(Route, { path: '/academic/marks', element: React.createElement(MarksUploadPage) })
        )
      ),
      '/academic/marks'
    );
    assert.equal(studentDirectMarks, '');

    const parentDirectMarks = renderWithAuth(
      'parent',
      React.createElement(
        Routes,
        null,
        React.createElement(
          Route,
          { element: React.createElement(ProtectedRoute, { roles: ACADEMIC_ROUTE_ROLES.marks }) },
          React.createElement(Route, { path: '/academic/marks', element: React.createElement(MarksUploadPage) })
        )
      ),
      '/academic/marks'
    );
    assert.equal(parentDirectMarks, '');
  });

  it('renders all 6 Academic Management pages with strict role-based controls', () => {
    // Timetable
    const hodTt = renderWithAuth('hod', React.createElement(TimetablePage));
    assert.match(hodTt, /<h1>Timetable<\/h1>/);
    assert.match(hodTt, /Add slot/);
    const staffTt = renderWithAuth('staff', React.createElement(TimetablePage));
    assert.doesNotMatch(staffTt, /Add slot/);

    // Attendance
    const staffAtt = renderWithAuth('staff', React.createElement(AttendancePage));
    assert.match(staffAtt, /<h1>Student Attendance<\/h1>/);
    assert.match(staffAtt, /Mark attendance/);
    const studentAtt = renderWithAuth('student', React.createElement(AttendancePage));
    assert.doesNotMatch(studentAtt, /Attendance Sessions/);

    // Examinations: Admin creates, HOD & Student are read-only
    const adminEx = renderWithAuth('admin', React.createElement(ExaminationsPage));
    assert.match(adminEx, /<h1>Examinations<\/h1>/);
    assert.match(adminEx, /Create examination/);
    const hodEx = renderWithAuth('hod', React.createElement(ExaminationsPage));
    assert.match(hodEx, /<h1>Examinations<\/h1>/);
    assert.doesNotMatch(hodEx, /Create examination/);

    // Marks & Upload
    const staffMk = renderWithAuth('staff', React.createElement(MarksUploadPage));
    assert.match(staffMk, /<h1>Marks Entry &amp; Excel Upload<\/h1>/);
    assert.match(staffMk, /Step 1: Preview Import/);
    const hodMk = renderWithAuth('hod', React.createElement(MarksUploadPage));
    assert.match(hodMk, /Read-only view/);
    assert.doesNotMatch(hodMk, /Step 1: Preview Import/);

    // Results & SGPA: Admin publishes, HOD & Student are read-only
    const adminRes = renderWithAuth('admin', React.createElement(ResultsPage));
    assert.match(adminRes, /<h1>Compiled Results &amp; SGPA<\/h1>/);
    assert.match(adminRes, /Publish Exam Results/);
    const hodRes = renderWithAuth('hod', React.createElement(ResultsPage));
    assert.doesNotMatch(hodRes, /Publish Exam Results/);
    const studentRes = renderWithAuth('student', React.createElement(ResultsPage));
    assert.doesNotMatch(studentRes, /Publish Exam Results/);

    // Academic Calendar: Admin manages, HOD & Student are read-only
    const adminCal = renderWithAuth('admin', React.createElement(AcademicCalendarPage));
    assert.match(adminCal, /<h1>Academic Calendar<\/h1>/);
    assert.match(adminCal, /Add event/);
    const hodCal = renderWithAuth('hod', React.createElement(AcademicCalendarPage));
    assert.doesNotMatch(hodCal, /Add event/);
    const studentCal = renderWithAuth('student', React.createElement(AcademicCalendarPage));
    assert.doesNotMatch(studentCal, /Add event/);
  });

  it('integrates Excel preview/confirm, attendance locking, timetable conflict errors, and result publishing via academicService', async () => {
    const captured = [];

    apiClient.defaults.adapter = async (config) => {
      captured.push({ method: config.method, url: config.url, data: config.data, params: config.params });

      if (config.url === '/timetables' && config.method === 'post') {
        const err = new Error('Conflict');
        err.response = { status: 409, data: { message: 'Room LH-1 is already booked' } };
        throw err;
      }
      if (config.url === '/attendance/a1/lock' && config.method === 'patch') {
        return { status: 200, data: { success: true, data: { attendance: { _id: 'a1', isLocked: true } } } };
      }
      if (config.url === '/results/marks/import/preview') {
        return {
          status: 200,
          data: {
            success: true,
            data: { totalRows: 2, validCount: 1, conflictCount: 1, errorCount: 0, validRows: [], conflictRows: [], errorRows: [] }
          }
        };
      }
      if (config.url === '/results/marks/import/confirm') {
        return {
          status: 200,
          data: {
            success: true,
            data: { totalRows: 2, importedCount: 2, failedCount: 0, imported: [], errors: [] }
          }
        };
      }
      if (config.url === '/results/examinations/e1/publish') {
        return {
          status: 200,
          data: { success: true, data: { examinationId: 'e1', publishedCount: 30 } }
        };
      }
      if (config.url === '/examinations') {
        return { status: 200, data: { success: true, data: { examinations: [] }, meta: { total: 0, page: 1, totalPages: 1 } } };
      }
      if (config.url === '/calendar') {
        return { status: 200, data: { success: true, data: { events: [] }, meta: { total: 0, page: 1, totalPages: 1 } } };
      }

      throw new Error(`Unexpected call: ${config.method} ${config.url}`);
    };

    await assert.rejects(() => timetablesApi.create({}), (e) => e.response?.status === 409);

    const locked = await attendanceApi.setLock('a1', true);
    assert.equal(locked.isLocked, true);

    const fakeBlob = new Blob(['PK'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const preview = await resultsApi.previewExcelImport({
      file: fakeBlob,
      examinationId: 'e1',
      subjectId: 's1',
      assessmentType: 'cia1'
    });
    assert.equal(preview.validCount, 1);
    assert.equal(preview.conflictCount, 1);

    const confirmed = await resultsApi.confirmExcelImport({
      file: fakeBlob,
      examinationId: 'e1',
      subjectId: 's1',
      assessmentType: 'cia1',
      confirmOverwrite: true
    });
    assert.equal(confirmed.importedCount, 2);

    const pub = await resultsApi.publishExam('e1');
    assert.equal(pub.publishedCount, 30);

    await examinationsApi.list({ status: 'scheduled', batch: '' });
    assert.equal(captured[5].params.batch, undefined);

    await calendarApi.list({ eventType: 'holiday' });
  });
});
