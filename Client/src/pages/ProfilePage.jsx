import { useState } from 'react';
import { KeyRound, Save, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { changePassword as changePasswordRequest } from '../services/authService.js';
import { getApiErrorMessage } from '../hooks/useResourceList.js';
import { StatusBadge } from '../components/common/StatusBadge.jsx';

export function ProfilePage() {
  const { user, updateProfile } = useAuth();

  const [name, setName] = useState(user?.name || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [profileError, setProfileError] = useState('');

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState('');
  const [passwordError, setPasswordError] = useState('');

  async function handleProfileSubmit(event) {
    event.preventDefault();
    setProfileError('');
    setProfileNotice('');
    setProfileSaving(true);
    try {
      const updated = await updateProfile({ name: name.trim() });
      setName(updated.name);
      setProfileNotice('Profile name updated successfully.');
    } catch (err) {
      setProfileError(getApiErrorMessage(err, 'Unable to update profile.'));
    } finally {
      setProfileSaving(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordError('');
    setPasswordNotice('');

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setPasswordSaving(true);
    try {
      const result = await changePasswordRequest({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordNotice(result?.message || 'Password updated successfully.');
    } catch (err) {
      setPasswordError(getApiErrorMessage(err, 'Unable to update password.'));
    } finally {
      setPasswordSaving(false);
    }
  }

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Account Settings</p>
          <h1>My Profile &amp; Security</h1>
        </div>
      </div>

      <div className="profile-grid">
        <article className="profile-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <UserCheck size={20} />
            <h2 style={{ margin: 0 }}>Account Details</h2>
          </div>

          <dl className="detail-list" style={{ marginBottom: 18 }}>
            <div className="detail-row">
              <dt>Email</dt>
              <dd>{user?.email || '—'}</dd>
            </div>
            <div className="detail-row">
              <dt>Role</dt>
              <dd style={{ textTransform: 'capitalize' }}>{String(user?.role || '').replace(/_/g, ' ')}</dd>
            </div>
            <div className="detail-row">
              <dt>Account Status</dt>
              <dd><StatusBadge status={String(user?.isActive ?? true)} /></dd>
            </div>
            <div className="detail-row">
              <dt>Last Login</dt>
              <dd>{user?.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'Current session'}</dd>
            </div>
          </dl>

          {profileNotice && <div className="alert-banner alert-success" role="status">{profileNotice}</div>}
          {profileError && <div className="alert-banner alert-error" role="alert">{profileError}</div>}

          <form onSubmit={handleProfileSubmit} className="form-grid">
            <div className="form-field full-width">
              <label htmlFor="profile-name">Display Name</label>
              <input
                id="profile-name"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="form-field full-width">
              <button type="submit" className="btn btn-primary" disabled={profileSaving}>
                <Save size={16} />
                <span>{profileSaving ? 'Saving...' : 'Save profile'}</span>
              </button>
            </div>
          </form>
        </article>

        <article className="profile-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <KeyRound size={20} />
            <h2 style={{ margin: 0 }}>Change Password</h2>
          </div>
          <p className="subtext" style={{ marginBottom: 16 }}>
            Use at least 8 characters including both letters and numbers. Changing your password revokes older refresh sessions.
          </p>

          {passwordNotice && <div className="alert-banner alert-success" role="status">{passwordNotice}</div>}
          {passwordError && <div className="alert-banner alert-error" role="alert">{passwordError}</div>}

          <form onSubmit={handlePasswordSubmit} className="form-grid">
            <div className="form-field full-width">
              <label htmlFor="pwd-current">Current Password</label>
              <input
                id="pwd-current"
                type="password"
                required
                minLength={8}
                autoComplete="current-password"
                value={passwordForm.currentPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
              />
            </div>
            <div className="form-field full-width">
              <label htmlFor="pwd-new">New Password</label>
              <input
                id="pwd-new"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={passwordForm.newPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              />
            </div>
            <div className="form-field full-width">
              <label htmlFor="pwd-confirm">Confirm New Password</label>
              <input
                id="pwd-confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={passwordForm.confirmPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
              />
            </div>
            <div className="form-field full-width">
              <button type="submit" className="btn btn-primary" disabled={passwordSaving}>
                <KeyRound size={16} />
                <span>{passwordSaving ? 'Updating...' : 'Update password'}</span>
              </button>
            </div>
          </form>
        </article>
      </div>
    </section>
  );
}
