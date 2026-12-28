import { ExternalLink, ShieldCheck } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.jsx';

export function LoginLaunchPage() {
  const { isDark, toggleTheme } = useTheme();
  const campusCoreUrl = import.meta.env?.VITE_CAMPUSCORE_URL || 'http://localhost:5173';
  const launchHref = `${campusCoreUrl.replace(/\/+$/, '')}/campusconnect`;

  return (
    <div className="cc-auth-page">
      <div className="cc-auth-card">
        <div className="cc-auth-banner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong style={{ fontSize: '1.25rem', display: 'block' }}>CampusConnect</strong>
              <span style={{ fontSize: '0.84rem', opacity: 0.9 }}>
                Real-Time College Communication Platform
              </span>
            </div>
            <button
              type="button"
              className="cc-btn"
              onClick={toggleTheme}
              style={{ background: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.28)', color: '#fff' }}
            >
              {isDark ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>

        <div className="cc-auth-body">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <ShieldCheck size={20} style={{ color: 'var(--cc-brand-accent)', flexShrink: 0, marginTop: 2 }} />
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--cc-text-secondary)', lineHeight: 1.5 }}>
              CampusConnect uses your existing CampusCore identity and active institutional permissions. Sign in through CampusCore to establish a secure communication session.
            </p>
          </div>

          <a href={launchHref} className="cc-btn cc-btn-primary" style={{ textDecoration: 'none', padding: '11px 16px' }}>
            <ExternalLink size={16} />
            <span>Continue with CampusCore</span>
          </a>

          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--cc-text-secondary)', textAlign: 'center' }}>
            CampusCore roles supported: Super Admin, Admin, HOD, Staff, Student, Parent
          </p>
        </div>
      </div>
    </div>
  );
}
