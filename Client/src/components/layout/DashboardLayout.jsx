import { Outlet } from 'react-router-dom';
import { Bell, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Sidebar } from './Sidebar.jsx';

const roleLabels = {
  super_admin: 'Super Administrator',
  admin: 'College Administrator',
  principal: 'Principal',
  hod: 'Head of Department',
  staff: 'Faculty',
  student: 'Student',
  parent: 'Parent'
};

export function DashboardLayout() {
  const { user, logout } = useAuth();

  return (
    <div className="dashboard-shell">
      <Sidebar roleLabel={roleLabels[user.role]} onLogout={logout} />
      <main className="dashboard-main">
        <header className="topbar">
          <div className="search-box">
            <Search size={17} />
            <input aria-label="Search" placeholder="Search CampusCore" />
          </div>
          <div className="topbar-actions">
            <button type="button" className="icon-button" aria-label="Notifications"><Bell size={19} /></button>
            <div className="user-avatar" aria-hidden="true">{user.name.charAt(0).toUpperCase()}</div>
            <div className="user-summary">
              <strong>{user.name}</strong>
              <span>{roleLabels[user.role]}</span>
            </div>
          </div>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
