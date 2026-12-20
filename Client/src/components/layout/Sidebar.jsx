import {
  Award,
  BookOpen,
  Building2,
  Calendar,
  CalendarClock,
  CheckSquare,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  UserCheck,
  Users,
  UsersRound
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { getAcademicNavItemsForRole, getCoreNavItemsForRole } from '../../routes/navigation.js';

const ICON_MAP = {
  departments: Building2,
  courses: GraduationCap,
  batches: Layers,
  subjects: BookOpen,
  sections: UsersRound,
  staff: UserCheck,
  students: Users,
  parents: Users,
  timetable: CalendarClock,
  attendance: CheckSquare,
  examinations: ClipboardList,
  marks: FileSpreadsheet,
  results: Award,
  calendar: Calendar
};

export function Sidebar({ role, roleLabel, onLogout, mobileOpen = false, onNavigate }) {
  const coreItems = getCoreNavItemsForRole(role);
  const academicItems = getAcademicNavItemsForRole(role);

  return (
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">C</div>
        <div>
          <strong>CampusCore</strong>
          <span>College Management</span>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Primary navigation">
        <NavLink
          to="/dashboard"
          end
          onClick={onNavigate}
          className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
        >
          <LayoutDashboard size={18} />
          <span>Dashboard</span>
        </NavLink>

        {coreItems.length > 0 && (
          <>
            <p className="sidebar-section-label">Core Management</p>
            {coreItems.map((item) => {
              const Icon = ICON_MAP[item.key] || Building2;
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  onClick={onNavigate}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </>
        )}

        {academicItems.length > 0 && (
          <>
            <p className="sidebar-section-label">Academic Management</p>
            {academicItems.map((item) => {
              const Icon = ICON_MAP[item.key] || Calendar;
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  onClick={onNavigate}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </>
        )}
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
