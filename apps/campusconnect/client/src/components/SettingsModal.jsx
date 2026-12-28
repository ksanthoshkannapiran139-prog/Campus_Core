import { useState } from 'react';
import { X } from 'lucide-react';
import { useOptionalTheme } from '../context/ThemeContext.jsx';

export function SettingsModal({ open, preferences, embedded = false, onClose, onSave }) {
  const { theme, setTheme } = useOptionalTheme();
  const [form, setForm] = useState(preferences);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="CampusConnect settings">
      <form className="cc-modal" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleSubmit}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Communication Settings</h3>
          <button type="button" className="cc-icon-btn" aria-label="Close settings" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {!embedded && setTheme && (
          <label style={{ fontSize: '0.86rem', fontWeight: 600 }}>
            Appearance Theme
            <select
              className="cc-select"
              style={{ marginTop: 6 }}
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
            >
              <option value="light">CampusCore Midnight Blue (Light)</option>
              <option value="dark">CampusCore Midnight Blue (Dark)</option>
            </select>
          </label>
        )}

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(form.showOnlineStatus)}
            onChange={(e) => setForm((p) => ({ ...p, showOnlineStatus: e.target.checked }))}
          />
          <span>Show my online presence status to authorized contacts</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(form.showReadReceipts)}
            onChange={(e) => setForm((p) => ({ ...p, showReadReceipts: e.target.checked }))}
          />
          <span>Send read receipts when viewing conversations</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(form.muteNotifications)}
            onChange={(e) => setForm((p) => ({ ...p, muteNotifications: e.target.checked }))}
          />
          <span>Mute CampusConnect message notifications globally</span>
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="cc-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="cc-btn cc-btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
