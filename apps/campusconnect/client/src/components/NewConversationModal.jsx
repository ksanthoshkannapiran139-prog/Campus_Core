import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { ccConversationsApi } from '../services/ccService.js';

export function NewConversationModal({ open, onClose, onSelectUser }) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const list = await ccConversationsApi.searchUsers({ q: query, limit: 25 });
        if (active) setUsers(list);
      } catch (err) {
        if (active) setError(err.response?.data?.message || 'Unable to load authorized contacts.');
      } finally {
        if (active) setLoading(false);
      }
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  return (
    <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Start direct message">
      <div className="cc-modal" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Start Direct Conversation</h3>
          <button type="button" className="cc-icon-btn" aria-label="Close modal" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ position: 'relative' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--cc-text-secondary)' }}
          />
          <input
            type="search"
            className="cc-input"
            style={{ paddingLeft: 32 }}
            placeholder="Search authorized CampusCore users..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
        </div>

        {error && <div style={{ color: 'var(--cc-danger)', fontSize: '0.85rem' }}>{error}</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
          {loading ? (
            <p style={{ color: 'var(--cc-text-secondary)', fontSize: '0.85rem' }}>Searching authorized users...</p>
          ) : users.length === 0 ? (
            <p style={{ color: 'var(--cc-text-secondary)', fontSize: '0.85rem' }}>
              No authorized contacts matched your search.
            </p>
          ) : (
            users.map((u) => (
              <button
                key={u.id}
                type="button"
                className="cc-conv-item"
                onClick={() => onSelectUser(u.id)}
              >
                <div className="cc-avatar">
                  {u.name.charAt(0).toUpperCase()}
                  {u.isOnline && <span className="cc-online-dot" />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="cc-conv-name">{u.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--cc-text-secondary)' }}>
                    {u.email} · {u.role.replace('_', ' ')}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
