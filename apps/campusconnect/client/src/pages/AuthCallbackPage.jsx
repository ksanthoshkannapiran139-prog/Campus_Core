import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export function extractHandoffFromHash(hash = '') {
  const normalized = String(hash || '').replace(/^#/, '');
  if (!normalized) return '';
  const params = new URLSearchParams(normalized);
  return (params.get('handoff') || '').trim();
}

export function AuthCallbackPage() {
  const { user, completeHandoff } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  const campusCoreUrl = (import.meta.env?.VITE_CAMPUSCORE_URL || 'http://localhost:5173').replace(/\/+$/, '');
  const relaunchHref = `${campusCoreUrl}/campusconnect`;

  useEffect(() => {
    let cancelled = false;
    const code = extractHandoffFromHash(window.location.hash);

    if (!code) {
      setError('Missing CampusCore SSO handoff credential.');
      return () => {
        cancelled = true;
      };
    }

    async function runExchange() {
      try {
        await completeHandoff(code);
        if (!cancelled) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          navigate('/', { replace: true });
        }
      } catch (err) {
        if (!cancelled) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          setError(err.response?.data?.message || err.message || 'Unable to verify CampusCore authentication.');
        }
      }
    }

    runExchange();
    return () => {
      cancelled = true;
    };
  }, [completeHandoff, navigate]);

  if (user) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="cc-auth-page">
      <div className="cc-auth-card">
        <div className="cc-auth-banner">
          <strong style={{ fontSize: '1.15rem', display: 'block' }}>CampusConnect</strong>
          <span style={{ fontSize: '0.84rem', opacity: 0.9 }}>Completing CampusCore Single Sign-On</span>
        </div>
        <div className="cc-auth-body">
          {error ? (
            <>
              <div style={{ color: 'var(--cc-danger)', fontSize: '0.9rem' }}>{error}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <a href={relaunchHref} className="cc-btn cc-btn-primary" style={{ textDecoration: 'none' }}>
                  Relaunch from CampusCore
                </a>
                <button type="button" className="cc-btn" onClick={() => navigate('/login', { replace: true })}>
                  Return to Sign In
                </button>
              </div>
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--cc-text-secondary)' }}>
              Verifying your CampusCore identity and loading secure communication channels...
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
