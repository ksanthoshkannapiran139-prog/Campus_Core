import { LayoutDashboard, LogOut } from 'lucide-react';
import { NavLink } from 'react-router-dom';

export function Sidebar({ roleLabel, onLogout }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">C</div>
        <div>
          <strong>CampusCore</strong>
          <span>College Management</span>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Primary navigation">
        <NavLink to="/dashboard" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <LayoutDashboard size={18} />
          <span>Dashboard</span>
        </NavLink>
      </nav>

      <div className="sidebar-footer">
        <div className="role-chip"><span>{roleLabel}</span></div>
        <button type="button" className="logout-button" onClick={onLogout}>
          <LogOut size={17} />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  );
}
