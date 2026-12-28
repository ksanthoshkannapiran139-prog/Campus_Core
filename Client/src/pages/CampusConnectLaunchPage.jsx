import { useEffect, useRef, useState } from 'react';
import { ExternalLink, MessageSquare, RefreshCw } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader.jsx';
import { requestCampusConnectHandoff } from '../services/authService.js';

export function CampusConnectLaunchPage() {
  const [status, setStatus] = useState('preparing');
  const [error, setError] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const autoLaunchedRef = useRef(false);

  async function launch() {
    setStatus('preparing');
    setError('');
    try {
      const { code } = await requestCampusConnectHandoff();
      const baseUrl = (import.meta.env?.VITE_CAMPUSCONNECT_URL || 'http://localhost:5174').replace(/\/+$/, '');
      const url = `${baseUrl}/auth/callback#handoff=${encodeURIComponent(code)}`;
      setTargetUrl(url);
      setStatus('ready');
      if (typeof window !== 'undefined') {
        window.location.assign(url);
      }
    } catch (err) {
      setStatus('error');
      setError(err.response?.data?.message || 'Unable to generate CampusConnect launch session.');
    }
  }

  useEffect(() => {
    if (autoLaunchedRef.current) return;
    autoLaunchedRef.current = true;
    launch();
  }, []);

  return (
    <div className="page-stack">
      <PageHeader
        title="CampusConnect"
        subtitle="Real-time institutional messaging, groups, file sharing, and calling."
      />

      <div className="panel" style={{ maxWidth: 580, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <MessageSquare size={20} style={{ color: 'var(--color-brand-primary)' }} />
          <strong>
            {status === 'preparing'
              ? 'Preparing secure single sign-on session...'
              : status === 'ready'
                ? 'Redirecting to CampusConnect...'
                : 'CampusConnect Launch Failed'}
          </strong>
        </div>

        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
          Your CampusCore role and academic access controls are verified automatically without sharing refresh tokens.
        </p>

        {error && <div className="error-banner">{error}</div>}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {targetUrl && (
            <a href={targetUrl} className="primary-button" style={{ textDecoration: 'none' }}>
              <ExternalLink size={16} />
              <span>Open CampusConnect Now</span>
            </a>
          )}
          <button type="button" className="secondary-button" onClick={launch}>
            <RefreshCw size={15} />
            <span>Retry SSO Handoff</span>
          </button>
        </div>
      </div>
    </div>
  );
}
