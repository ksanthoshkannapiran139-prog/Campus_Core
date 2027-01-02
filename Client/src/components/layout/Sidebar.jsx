import {
  Award,
  Bell,
  BookOpen,
  Building2,
  Calendar,
  CalendarClock,
  CheckSquare,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Receipt,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
  UsersRound,
  X
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import {
  ACTIVE_ROLES,
  getAcademicNavItemsForRole,
  getAdminNavItemsForRole,
  getCommunicationNavItemsForRole,
  getCoreNavItemsForRole,
  getDocumentNavItemsForRole,
  getFinanceNavItemsForRole,
  getNotificationNavItemsForRole
} from '../../routes/navigation.js';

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
  calendar: Calendar,
  fees: Receipt,
  documents: FileText,
  notifications: Bell,
  campusconnect: MessageSquare,
  users: UserCog,
  auditLogs: ShieldCheck
};

function renderNavSection(label, items, onNavigate) {
  if (!items || items.length === 0) return null;
  return (
    <>
      {label && <p className="sidebar-section-label">{label}</p>}
      {items.map((item) => {
        const Icon = ICON_MAP[item.key] || Building2;
        return (
          <NavLink
            key={item.key}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </>
  );
}

export function ResponsiveSidebar({
  role,
  roleLabel,
  mobileOpen = false,
  onNavigate,
  onClose,
  drawerRef
}) {
  const isActiveRole = ACTIVE_ROLES.includes(role);
  const coreItems = getCoreNavItemsForRole(role);
  const academicItems = getAcademicNavItemsForRole(role);
  const financeItems = getFinanceNavItemsForRole(role);
  const documentItems = getDocumentNavItemsForRole(role);
  const notificationItems = getNotificationNavItemsForRole(role);
  const communicationItems = getCommunicationNavItemsForRole(role);
  const adminItems = getAdminNavItemsForRole(role);

  const profileAtTop = role === 'student';

  return (
    <aside
      ref={drawerRef}
      id="campuscore-sidebar"
      className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}
      aria-label="Sidebar navigation"
    >
      <div className="brand">
        <div className="brand-identity">
          <div className="brand-mark" aria-hidden="true">C</div>
          <div>
            <strong>CampusCore</strong>
            <span>College Management</span>
          </div>
        </div>
        <button
          id="sidebar-close-btn"
          type="button"
          className="sidebar-close-button"
          aria-label="Close navigation menu"
          onClick={onClose || onNavigate}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Primary navigation">
        {isActiveRole && (
          <NavLink
            to="/dashboard"
            onClick={onNavigate}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            <LayoutDashboard size={18} aria-hidden="true" />
            <span>Dashboard</span>
          </NavLink>
        )}

        {isActiveRole && profileAtTop && (
          <NavLink
            to="/profile"
            onClick={onNavigate}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            <UserCheck size={18} aria-hidden="true" />
            <span>My Profile</span>
          </NavLink>
        )}

        {renderNavSection(
          role === 'admin' ? 'Core Management' : null,
          coreItems,
          onNavigate
        )}

        {renderNavSection(
          role === 'admin' ? 'Academic Management' : null,
          academicItems,
          onNavigate
        )}

        {renderNavSection(
          role === 'admin' ? 'Finance & Dues' : null,
          financeItems,
          onNavigate
        )}

        {renderNavSection(
          role === 'admin' ? 'Records' : null,
          documentItems,
          onNavigate
        )}

        {renderNavSection(null, notificationItems, onNavigate)}

        {renderNavSection(null, communicationItems, onNavigate)}

        {renderNavSection('Administration', adminItems, onNavigate)}

        {isActiveRole && !profileAtTop && (
          <NavLink
            to="/profile"
            onClick={onNavigate}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            <UserCheck size={18} aria-hidden="true" />
            <span>My Profile</span>
          </NavLink>
        )}
      </nav>

      <div className="sidebar-footer">
        <div className="role-chip"><span>{roleLabel || 'Restricted'}</span></div>
      </div>
    </aside>
  );
}

export const Sidebar = ResponsiveSidebar;
