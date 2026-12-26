import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, GraduationCap, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';

export function LoginPage() {
  const { user, login } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      await login(form.email, form.password);
      navigate(location.state?.from || '/dashboard', { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-brand-panel" aria-label="Institutional overview">
        <div className="login-brand-content">
          <div className="login-crest-row">
            <div className="login-logo"><GraduationCap size={28} /></div>
            <div className="login-crest-meta">
              <strong>CampusCore</strong>
              <span>Centralized College Management</span>
            </div>
          </div>

          <div>
            <p className="eyebrow">Institutional ERP Portal</p>
            <h1>One College.<br />One Platform.<br />Everyone Connected.</h1>
            <p className="brand-description">
              Unified academic governance, attendance, examinations, finance, documents, and family visibility built for modern campuses.
            </p>
          </div>

          <ul className="login-pillars" aria-label="Core capabilities">
            <li><strong>Academics</strong>Timetables, attendance &amp; SGPA results</li>
            <li><strong>Governance</strong>Six-role RBAC &amp; immutable audit logs</li>
            <li><strong>Finance</strong>Fee structures, invoices &amp; waivers</li>
            <li><strong>Portals</strong>Dedicated Student &amp; Parent views</li>
          </ul>
        </div>
      </section>

      <section className="login-form-panel">
        <div className="login-theme-corner">
          <button
            type="button"
            className="icon-button"
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}
          >
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>

        <form className="login-form" onSubmit={submit}>
          <div className="mobile-brand">
            <GraduationCap size={24} />
            <strong>CampusCore</strong>
          </div>
          <div className="form-heading">
            <p className="eyebrow">Authorized sign-in</p>
            <h2>Welcome back</h2>
            <p>Sign in with your institutional CampusCore credentials.</p>
          </div>

          {error && <div className="error-alert" role="alert">{error}</div>}

          <label className="field-label">
            <span>Email address</span>
            <input
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="name@campuscore.edu"
              autoComplete="email"
              required
            />
          </label>

          <label className="field-label">
            <span>Password</span>
            <div className="password-field">
              <input
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                placeholder="Enter your password"
                autoComplete="current-password"
                minLength={8}
                required
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          <button className="primary-button" type="submit" disabled={submitting}>
            <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
            {!submitting && <ArrowRight size={18} />}
          </button>
        </form>
      </section>
    </main>
  );
}
