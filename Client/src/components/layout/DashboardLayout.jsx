import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { CampusConnectRealtimeProvider } from '../../context/CampusConnectRealtimeContext.jsx';
import { InstitutionalHeader } from './InstitutionalHeader.jsx';
import { ResponsiveSidebar } from './Sidebar.jsx';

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
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const menuButtonRef = useRef(null);
  const sidebarRef = useRef(null);
  const wasOpenRef = useRef(false);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
  }, []);

  // Close drawer automatically on route changes
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, location.search]);

  // Ensure resizing back to Desktop (>= 1025px) clears drawer state & body scroll lock
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(min-width: 1025px)');
    function handleChange(event) {
      if (event.matches) {
        setDrawerOpen(false);
      }
    }
    if (mq.addEventListener) {
      mq.addEventListener('change', handleChange);
      return () => mq.removeEventListener('change', handleChange);
    }
    mq.addListener(handleChange);
    return () => mq.removeListener(handleChange);
  }, []);

  // Prevent background scrolling while tablet/mobile drawer is open
  useEffect(() => {
    if (!drawerOpen || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  // Focus management and keyboard handling (Escape + focus wrap) for the navigation drawer
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    if (drawerOpen) {
      wasOpenRef.current = true;
      const frame = window.requestAnimationFrame(() => {
        const closeBtn = sidebarRef.current?.querySelector('#sidebar-close-btn');
        const firstLink = sidebarRef.current?.querySelector('a[href], button:not([disabled])');
        (closeBtn || firstLink)?.focus();
      });

      function handleKeyDown(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          setDrawerOpen(false);
          return;
        }
        if (event.key === 'Tab' && sidebarRef.current) {
          const focusables = Array.from(
            sidebarRef.current.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
          ).filter((el) => el.offsetParent !== null);
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }

      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.cancelAnimationFrame(frame);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
    return undefined;
  }, [drawerOpen]);

  const roleLabel = roleLabels[user.role] || 'Campus Member';

  return (
    <CampusConnectRealtimeProvider>
      <div className="dashboard-shell">
        <a className="skip-link" href="#main-content">Skip to main content</a>
        <div
          className={`sidebar-backdrop ${drawerOpen ? 'open' : ''}`}
          onClick={closeDrawer}
          aria-hidden="true"
        />
        <ResponsiveSidebar
          role={user.role}
          roleLabel={roleLabel}
          mobileOpen={drawerOpen}
          drawerRef={sidebarRef}
          onNavigate={closeDrawer}
          onClose={closeDrawer}
        />
        <div className="dashboard-main">
          <InstitutionalHeader
            user={user}
            roleLabel={roleLabel}
            mobileOpen={drawerOpen}
            menuButtonRef={menuButtonRef}
            onToggleMobile={() => setDrawerOpen((prev) => !prev)}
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
