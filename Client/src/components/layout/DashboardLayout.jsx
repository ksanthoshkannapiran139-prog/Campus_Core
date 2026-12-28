import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { CampusConnectRealtimeProvider } from '../../context/CampusConnectRealtimeContext.jsx';
import { InstitutionalHeader } from './InstitutionalHeader.jsx';
import { Sidebar } from './Sidebar.jsx';

const roleLabels = {
  super_admin: 'Super Administrator',
  admin: 'College Administrator',
  hod: 'Head of Department',
  staff: 'Faculty',
  student: 'Student',
  parent: 'Parent'
};

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  const roleLabel = roleLabels[user.role] || 'Campus Member';

  return (
    <CampusConnectRealtimeProvider>
      <div className="dashboard-shell">
        <a className="skip-link" href="#main-content">Skip to main content</a>
        <div
          className={`sidebar-backdrop ${mobileOpen ? 'open' : ''}`}
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
        <Sidebar
          role={user.role}
          roleLabel={roleLabel}
          mobileOpen={mobileOpen}
          onNavigate={() => setMobileOpen(false)}
        />
        <div className="dashboard-main">
          <InstitutionalHeader
            user={user}
            roleLabel={roleLabel}
            mobileOpen={mobileOpen}
            onToggleMobile={() => setMobileOpen((prev) => !prev)}
            onLogout={logout}
          />
          <main id="main-content" tabIndex={-1}>
            <Outlet />
          </main>
        </div>
      </div>
    </CampusConnectRealtimeProvider>
  );
}
