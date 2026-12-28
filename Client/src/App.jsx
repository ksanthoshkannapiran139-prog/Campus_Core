import { Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from './components/layout/DashboardLayout.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { DepartmentsPage } from './pages/core/DepartmentsPage.jsx';
import { CoursesPage } from './pages/core/CoursesPage.jsx';
import { BatchesPage } from './pages/core/BatchesPage.jsx';
import { SubjectsPage } from './pages/core/SubjectsPage.jsx';
import { SectionsPage } from './pages/core/SectionsPage.jsx';
import { StaffPage } from './pages/core/StaffPage.jsx';
import { StudentsPage } from './pages/core/StudentsPage.jsx';
import { ParentsPage } from './pages/core/ParentsPage.jsx';
import { TimetablePage } from './pages/academic/TimetablePage.jsx';
import { AttendancePage } from './pages/academic/AttendancePage.jsx';
import { ExaminationsPage } from './pages/academic/ExaminationsPage.jsx';
import { MarksUploadPage } from './pages/academic/MarksUploadPage.jsx';
import { ResultsPage } from './pages/academic/ResultsPage.jsx';
import { AcademicCalendarPage } from './pages/academic/AcademicCalendarPage.jsx';
import { ProfilePage } from './pages/ProfilePage.jsx';
import { DocumentsPage } from './pages/DocumentsPage.jsx';
import { NotificationsPage } from './pages/NotificationsPage.jsx';
import { CampusConnectPage } from './pages/CampusConnectPage.jsx';
import { UsersPage } from './pages/core/UsersPage.jsx';
import { AuditLogsPage } from './pages/core/AuditLogsPage.jsx';
import { FeesPage } from './pages/finance/FeesPage.jsx';
import { ProtectedRoute } from './routes/ProtectedRoute.jsx';
import { RoleDashboard } from './routes/RoleDashboard.jsx';
import {
  ACADEMIC_ROUTE_ROLES,
  ADMIN_ROUTE_ROLES,
  COMMUNICATION_ROUTE_ROLES,
  CORE_ROUTE_ROLES,
  DOCUMENT_ROUTE_ROLES,
  FINANCE_ROUTE_ROLES,
  NOTIFICATION_ROUTE_ROLES
} from './routes/navigation.js';

const rolePaths = {
  'super-admin': 'super_admin',
  admin: 'admin',
  hod: 'hod',
  staff: 'staff',
  student: 'student',
  parent: 'parent'
};

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />}>
            <Route path="/dashboard" element={<RoleDashboard />} />
            {Object.entries(rolePaths).map(([path, role]) => (
              <Route
                key={role}
                path={`/dashboard/${path}`}
                element={<ProtectedRoute roles={[role]} />}
              >
                <Route index element={<DashboardPage />} />
              </Route>
            ))}

            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.departments} />}>
              <Route path="/core/departments" element={<DepartmentsPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.courses} />}>
              <Route path="/core/courses" element={<CoursesPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.batches} />}>
              <Route path="/core/batches" element={<BatchesPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.subjects} />}>
              <Route path="/core/subjects" element={<SubjectsPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.sections} />}>
              <Route path="/core/sections" element={<SectionsPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.staff} />}>
              <Route path="/core/staff" element={<StaffPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.students} />}>
              <Route path="/core/students" element={<StudentsPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={CORE_ROUTE_ROLES.parents} />}>
              <Route path="/core/parents" element={<ParentsPage />} />
            </Route>

            <Route element={<ProtectedRoute roles={ACADEMIC_ROUTE_ROLES.timetable} />}>
              <Route path="/academic/timetable" element={<TimetablePage />} />
            </Route>
            <Route element={<ProtectedRoute roles={ACADEMIC_ROUTE_ROLES.attendance} />}>
              <Route path="/academic/attendance" element={<AttendancePage />} />
            </Route>
            <Route element={<ProtectedRoute roles={ACADEMIC_ROUTE_ROLES.examinations} />}>
              <Route path="/academic/examinations" element={<ExaminationsPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={ACADEMIC_ROUTE_ROLES.marks} />}>
              <Route path="/academic/marks" element={<MarksUploadPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={ACADEMIC_ROUTE_ROLES.results} />}>
              <Route path="/academic/results" element={<ResultsPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={ACADEMIC_ROUTE_ROLES.calendar} />}>
              <Route path="/academic/calendar" element={<AcademicCalendarPage />} />
            </Route>

            <Route element={<ProtectedRoute roles={FINANCE_ROUTE_ROLES.fees} />}>
              <Route path="/finance/fees" element={<FeesPage />} />
            </Route>

            <Route element={<ProtectedRoute roles={DOCUMENT_ROUTE_ROLES.documents} />}>
              <Route path="/documents" element={<DocumentsPage />} />
            </Route>

            <Route element={<ProtectedRoute roles={NOTIFICATION_ROUTE_ROLES.notifications} />}>
              <Route path="/notifications" element={<NotificationsPage />} />
            </Route>

            <Route element={<ProtectedRoute roles={COMMUNICATION_ROUTE_ROLES.campusconnect} />}>
              <Route path="/campusconnect" element={<CampusConnectPage />} />
            </Route>

            <Route element={<ProtectedRoute roles={ADMIN_ROUTE_ROLES.users} />}>
              <Route path="/admin/users" element={<UsersPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={ADMIN_ROUTE_ROLES.auditLogs} />}>
              <Route path="/admin/audit-logs" element={<AuditLogsPage />} />
            </Route>
            <Route element={<ProtectedRoute roles={ADMIN_ROUTE_ROLES.profile} />}>
              <Route path="/profile" element={<ProfilePage />} />
            </Route>
          </Route>
        </Route>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
      </AuthProvider>
    </ThemeProvider>
  );
}
