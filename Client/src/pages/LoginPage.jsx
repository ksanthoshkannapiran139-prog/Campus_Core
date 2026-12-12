import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, GraduationCap } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export function LoginPage() {
  const { user, login } = useAuth();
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
      <section className="login-brand-panel">
        <div className="login-brand-content">
          <div className="login-logo"><GraduationCap size={28} /></div>
          <div>
            <p className="eyebrow">CampusCore</p>
            <h1>One college.<br />One connected platform.</h1>
            <p className="brand-description">One place for academic management, communication, and campus operations.</p>
          </div>
        </div>
      </section>

      <section className="login-form-panel">
        <form className="login-form" onSubmit={submit}>
          <div className="mobile-brand"><GraduationCap size={24} /><strong>CampusCore</strong></div>
          <div className="form-heading">
            <p className="eyebrow">Secure access</p>
            <h2>Welcome back</h2>
            <p>Sign in to your CampusCore account.</p>
          </div>

          {error && <div className="error-alert" role="alert">{error}</div>}

          <label className="field-label">
            <span>Email address</span>
            <input
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              placeholder="name@college.edu"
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
              <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)}>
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
