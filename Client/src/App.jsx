import { Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from './components/layout/DashboardLayout.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { ProtectedRoute } from './routes/ProtectedRoute.jsx';
import { RoleDashboard } from './routes/RoleDashboard.jsx';

const rolePaths = {
  'super-admin': 'super_admin',
  admin: 'admin',
  principal: 'principal',
  hod: 'hod',
  staff: 'staff',
  student: 'student',
  parent: 'parent'
};

export default function App() {
  return (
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
          </Route>
        </Route>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AuthProvider>
  );
}
