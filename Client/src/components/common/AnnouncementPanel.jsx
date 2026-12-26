import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';

export function AnnouncementPanel({
  title = 'Institutional Notices & Notifications',
  notifications = [],
  emptyText = 'No recent announcements or alerts.',
  viewAllTo = '/notifications'
}) {
  return (
    <article className="profile-card announcement-card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>
          <Bell size={17} style={{ color: 'var(--color-accent-gold-strong)' }} />
          <span>{title}</span>
        </h2>
        {viewAllTo && (
          <Link to={viewAllTo} className="btn btn-secondary btn-sm">
            View all
          </Link>
        )}
      </div>

      {notifications.length === 0 ? (
        <p className="subtext">{emptyText}</p>
      ) : (
        <ul className="announcement-list">
          {notifications.map((n) => (
            <li className="announcement-item" key={n._id}>
              <strong>{n.title}</strong>
              <p>{n.message}</p>
              <time>{new Date(n.createdAt).toLocaleString()}</time>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
