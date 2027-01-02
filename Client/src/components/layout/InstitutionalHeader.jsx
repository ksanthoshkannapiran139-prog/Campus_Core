import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, Moon, Search, Sun, UserCheck, X } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { GlobalSearchBar } from './GlobalSearchBar.jsx';
import { NotificationCenter } from './NotificationCenter.jsx';

export function InstitutionalHeader({
  user,
  roleLabel,
  mobileOpen,
  menuButtonRef,
  onToggleMobile,
  onLogout
}) {
  const { isDark, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    function handleOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    }
    function handleKey(event) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setMobileSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  return (
    <>
      <div className="institutional-utility-bar">
        <div className="institutional-utility-brand">
          <span className="institutional-utility-dot" aria-hidden="true" />
          <span>CampusCore — One College. One Platform. Everyone Connected.</span>
        </div>
        <span className="institutional-utility-meta">{roleLabel} Portal</span>
      </div>

      <header className={`topbar ${mobileSearchOpen ? 'mobile-search-open' : ''}`}>
        <div className="topbar-left">
          <button
            ref={menuButtonRef}
            type="button"
            className="mobile-menu-button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            aria-controls="campuscore-sidebar"
            onClick={onToggleMobile}
          >
            <Menu size={20} aria-hidden="true" />
          </button>

          <Link to="/dashboard" className="topbar-brand" aria-label="CampusCore Dashboard">
            <span className="topbar-brand-mark" aria-hidden="true">C</span>
            <span className="topbar-brand-text">
              <strong>CampusCore</strong>
              <span>{roleLabel}</span>
            </span>
          </Link>
        </div>

        <div className="topbar-search-slot">
          <GlobalSearchBar onResultSelect={() => setMobileSearchOpen(false)} />
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="icon-button mobile-search-toggle"
            aria-label={mobileSearchOpen ? 'Close search bar' : 'Open search bar'}
            aria-expanded={mobileSearchOpen}
            onClick={() => setMobileSearchOpen((prev) => !prev)}
          >
            {mobileSearchOpen ? <X size={18} aria-hidden="true" /> : <Search size={18} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className="icon-button"
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}
          >
            {isDark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          </button>

          <NotificationCenter />

          <div className="profile-menu-wrap" ref={menuRef}>
            <button
              type="button"
              className="profile-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Account menu for ${user?.name || 'User'}`}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <div className="user-avatar" aria-hidden="true">
                {(user?.name || 'U').charAt(0).toUpperCase()}
              </div>
              <div className="user-summary" style={{ textAlign: 'left' }}>
                <strong>{user?.name || 'User'}</strong>
                <span>{roleLabel}</span>
              </div>
              <ChevronDown size={15} className="profile-trigger-chevron" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="profile-dropdown" role="menu" aria-label="Account menu">
                <div className="profile-dropdown-head">
                  <strong>{user?.name || 'User'}</strong>
                  <span className="profile-dropdown-role">{roleLabel}</span>
                  <span className="profile-dropdown-email">{user?.email || ''}</span>
                </div>
                <Link
                  to="/profile"
                  role="menuitem"
                  className="row-menu-item"
                  onClick={() => setMenuOpen(false)}
                >
                  <UserCheck size={15} aria-hidden="true" />
                  <span>My Profile</span>
                </Link>
                <div className="row-menu-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="row-menu-item danger"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                >
                  <LogOut size={15} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
    </>
  );
}
