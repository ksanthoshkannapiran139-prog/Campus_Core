import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { AuthCallbackPage } from './pages/AuthCallbackPage.jsx';
import { LoginLaunchPage } from './pages/LoginLaunchPage.jsx';
import { WorkspacePage } from './pages/WorkspacePage.jsx';

function ProtectedWorkspace() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="cc-auth-page">
        <div className="cc-card" style={{ padding: 20 }}>Restoring CampusConnect session...</div>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <WorkspacePage />;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <div className="cc-root cc-standalone">
          <Routes>
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/login" element={<LoginLaunchPage />} />
            <Route path="/" element={<ProtectedWorkspace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </AuthProvider>
    </ThemeProvider>
  );
}
