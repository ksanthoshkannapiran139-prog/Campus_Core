import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ccConversationsApi } from '../services/ccService.js';

export function AddMembersModal({ open, conversation, onClose, onAdd }) {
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
        const existingSet = new Set((conversation?.members || []).map((m) => m.id));
        if (active) setCandidates(list.filter((u) => !existingSet.has(u.id)));
      } catch {
        // ignore
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query, conversation]);

  if (!open || !conversation) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (selectedIds.size === 0) return;
    setSubmitting(true);
    setError('');
    try {
      await onAdd(conversation._id, [...selectedIds]);
      setSelectedIds(new Set());
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to add selected members.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Add group members">
      <form className="cc-modal" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={handleSubmit}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Add Members to {conversation.name}</h3>
          <button type="button" className="cc-icon-btn" aria-label="Close modal" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {error && <div style={{ color: 'var(--cc-danger)', fontSize: '0.85rem' }}>{error}</div>}

        <input
          type="search"
          className="cc-input"
          placeholder="Search authorized users..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {candidates.length === 0 ? (
            <p style={{ color: 'var(--cc-text-secondary)', fontSize: '0.85rem' }}>No additional authorized users found.</p>
          ) : (
            candidates.map((u) => (
              <label key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedIds.has(u.id)}
                  onChange={() => {
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(u.id)) next.delete(u.id);
                      else next.add(u.id);
                      return next;
                    });
                  }}
                />
                <span>{u.name}</span>
                <span className="cc-badge" style={{ marginLeft: 'auto' }}>{u.role.replace('_', ' ')}</span>
              </label>
            ))
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="cc-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="cc-btn cc-btn-primary" disabled={submitting || selectedIds.size === 0}>
            {submitting ? 'Adding...' : 'Add Selected'}
          </button>
        </div>
      </form>
    </div>
  );
}
