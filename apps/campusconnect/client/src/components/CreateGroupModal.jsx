import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ccConversationsApi } from '../services/ccService.js';

export function CreateGroupModal({ open, userRole, onClose, onCreate }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupCategory, setGroupCategory] = useState('custom');
  const [onlyAdminsCanPost, setOnlyAdminsCanPost] = useState(false);
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const list = await ccConversationsApi.searchUsers({ q: query, limit: 35 });
        if (active) setCandidates(list);
      } catch {
        // handled cleanly
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  function toggleMember(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim(),
        groupCategory,
        onlyAdminsCanPost,
        memberIds: [...selectedIds]
      });
      setName('');
      setDescription('');
      setSelectedIds(new Set());
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create group conversation.');
    } finally {
      setSubmitting(false);
    }
  }

  const allowedCategories = ['super_admin', 'admin'].includes(userRole)
    ? ['custom', 'class', 'department', 'staff', 'admin']
    : userRole === 'hod'
      ? ['custom', 'class', 'department', 'staff']
      : ['custom', 'class', 'staff'];

  return (
    <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Create group conversation">
      <form className="cc-modal" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={handleSubmit}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Create Group Conversation</h3>
          <button type="button" className="cc-icon-btn" aria-label="Close modal" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {error && <div style={{ color: 'var(--cc-danger)', fontSize: '0.85rem' }}>{error}</div>}

        <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
          Group Name
          <input
            type="text"
            className="cc-input"
            style={{ marginTop: 4 }}
            required
            minLength={2}
            placeholder="e.g., BSc CS Year 2 Announcement"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
          Category
          <select
            className="cc-select"
            style={{ marginTop: 4 }}
            value={groupCategory}
            onChange={(e) => setGroupCategory(e.target.value)}
          >
            {allowedCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat.toUpperCase()} GROUP
              </option>
            ))}
          </select>
        </label>

        <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
          Description (optional)
          <input
            type="text"
            className="cc-input"
            style={{ marginTop: 4 }}
            placeholder="Purpose of this group"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={onlyAdminsCanPost}
            onChange={(e) => setOnlyAdminsCanPost(e.target.checked)}
          />
          <span>Announcement mode (only admins can send messages)</span>
        </label>

        <div>
          <span style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: 6 }}>
            Add Authorized Members ({selectedIds.size} selected)
          </span>
          <input
            type="search"
            className="cc-input"
            placeholder="Filter members..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ marginBottom: 8 }}
          />
          <div style={{ maxHeight: 165, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {candidates.map((u) => (
              <label
                key={u.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 6,
                  background: selectedIds.has(u.id) ? 'var(--cc-active-row)' : 'transparent',
                  cursor: 'pointer',
                  fontSize: '0.84rem'
                }}
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(u.id)}
                  onChange={() => toggleMember(u.id)}
                />
                <span>{u.name}</span>
                <span className="cc-badge" style={{ marginLeft: 'auto' }}>{u.role.replace('_', ' ')}</span>
              </label>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button type="button" className="cc-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="cc-btn cc-btn-primary" disabled={submitting || !name.trim()}>
            {submitting ? 'Creating...' : 'Create Group'}
          </button>
        </div>
      </form>
    </div>
  );
}
