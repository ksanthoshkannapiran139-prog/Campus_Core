import {
  ExternalLink,
  LogOut,
  MessageSquarePlus,
  Moon,
  Search,
  Settings,
  Sun,
  Users
} from 'lucide-react';
import { useOptionalTheme } from '../context/ThemeContext.jsx';

function formatShortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function LeftSidebar({
  user,
  conversations,
  selectedId,
  searchQuery,
  onSearchChange,
  onSelectConversation,
  onOpenNewDm,
  onOpenCreateGroup,
  onOpenSettings,
  onLogout,
  socketConnected,
  mobileHidden = false,
  embedded = false
}) {
  const { isDark, toggleTheme } = useOptionalTheme();
  const campusCoreUrl = import.meta.env?.VITE_CAMPUSCORE_URL || 'http://localhost:5173';
  const canCreateGroups = ['super_admin', 'admin', 'hod', 'staff'].includes(user?.role);

  const directConversations = conversations.filter((c) => c.type === 'direct');
  const groupConversations = conversations.filter((c) => c.type === 'group');

  function renderItem(conv) {
    const isActive = conv._id === selectedId;
    const isOnline = conv.type === 'direct' ? Boolean(conv.peer?.isOnline) : false;
    const initials = (conv.name || 'C').slice(0, 2).toUpperCase();
    const preview = conv.lastMessage?.text || (conv.type === 'group' ? `${conv.memberCount} members` : 'Start a conversation');

    return (
      <button
        key={conv._id}
        type="button"
        onClick={() => onSelectConversation(conv)}
        className={`cc-conv-item ${isActive ? 'active' : ''}`}
      >
        <div className="cc-avatar" aria-hidden="true">
          {conv.type === 'group' ? <Users size={16} /> : initials}
          {isOnline && <span className="cc-online-dot" title="Online" />}
        </div>
        <div className="cc-conv-meta">
          <div className="cc-conv-top">
            <span className="cc-conv-name">{conv.name}</span>
            <span className="cc-conv-time">
              {formatShortTime(conv.lastMessage?.sentAt || conv.lastMessageAt)}
            </span>
          </div>
          <div className="cc-conv-bottom">
            <span className="cc-conv-preview">{preview}</span>
            {conv.unreadCount > 0 && (
              <span className="cc-badge-unread" aria-label={`${conv.unreadCount} unread`}>
                {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  }

  return (
    <aside className={`cc-sidebar ${mobileHidden ? 'mobile-hidden' : ''}`} aria-label="CampusConnect navigation">
      <div className="cc-sidebar-brand">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="cc-brand-mark" aria-hidden="true">CC</div>
          <div>
            <strong style={{ display: 'block', fontSize: '0.98rem' }}>CampusConnect</strong>
            <span style={{ fontSize: '0.72rem', opacity: 0.85 }}>CampusCore Real-Time</span>
          </div>
        </div>
        {!embedded && (
          <a
            href={campusCoreUrl}
            className="cc-icon-btn"
            title="Open CampusCore Portal"
            aria-label="Open CampusCore Portal"
            style={{ background: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.2)', color: '#fff' }}
          >
            <ExternalLink size={15} />
          </a>
        )}
      </div>

      <div className="cc-profile-strip">
        <div className="cc-avatar" aria-hidden="true">
          {(user?.name || 'U').charAt(0).toUpperCase()}
          {socketConnected && <span className="cc-online-dot" title="Connected" />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ display: 'block', fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {user?.name || 'User'}
          </strong>
          <span style={{ fontSize: '0.75rem', color: 'var(--cc-text-secondary)', textTransform: 'uppercase' }}>
            {user?.role?.replace('_', ' ')} · {socketConnected ? 'Live' : 'Connecting'}
          </span>
        </div>
      </div>

      <div className="cc-sidebar-controls">
        <div style={{ position: 'relative' }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--cc-text-secondary)' }}
            aria-hidden="true"
          />
          <input
            type="search"
            className="cc-input"
            style={{ paddingLeft: 32 }}
            placeholder="Search conversations..."
            aria-label="Search conversations"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="cc-btn cc-btn-primary" style={{ flex: 1 }} onClick={onOpenNewDm}>
            <MessageSquarePlus size={15} />
            <span>New Chat</span>
          </button>
          {canCreateGroups && (
            <button type="button" className="cc-btn" style={{ flex: 1 }} onClick={onOpenCreateGroup}>
              <Users size={15} />
              <span>New Group</span>
            </button>
          )}
        </div>
      </div>

      <div className="cc-conv-list">
        {directConversations.length === 0 && groupConversations.length === 0 ? (
          <p style={{ padding: '20px 12px', textAlign: 'center', fontSize: '0.85rem', color: 'var(--cc-text-secondary)' }}>
            No conversations found. Start a direct chat with an authorized colleague, faculty member, or student.
          </p>
        ) : (
          <>
            {directConversations.length > 0 && (
              <>
                <p className="cc-section-heading">Direct Messages ({directConversations.length})</p>
                {directConversations.map(renderItem)}
              </>
            )}
            {groupConversations.length > 0 && (
              <>
                <p className="cc-section-heading">Group Conversations ({groupConversations.length})</p>
                {groupConversations.map(renderItem)}
              </>
            )}
          </>
        )}
      </div>

      <div className="cc-sidebar-footer">
        <div style={{ display: 'flex', gap: 6 }}>
          {!embedded && toggleTheme && (
            <button
              type="button"
              className="cc-icon-btn"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={toggleTheme}
            >
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          )}
          <button
            type="button"
            className="cc-icon-btn"
            aria-label="Communication settings"
            title="Settings"
            onClick={onOpenSettings}
          >
            <Settings size={16} />
          </button>
        </div>

        {!embedded && (
          <button type="button" className="cc-btn" onClick={onLogout}>
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        )}
      </div>
    </aside>
  );
}
