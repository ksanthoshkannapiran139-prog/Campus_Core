import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { resolveNotificationTarget } from '../components/layout/NotificationCenter.jsx';
import { notificationsApi } from '../services/notificationService.js';
import { getApiErrorMessage } from '../hooks/useResourceList.js';
import { PageHeader } from '../components/common/PageHeader.jsx';
import { Pagination } from '../components/common/Pagination.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';

export function NotificationsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false });
  const [page, setPage] = useState(1);
  const [filterMode, setFilterMode] = useState('all');
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await notificationsApi.list({
        page,
        limit: 20,
        ...(filterMode === 'unread' ? { unreadOnly: 'true' } : {})
      });
      setItems(res.items || []);
      setUnreadCount(res.unreadCount ?? 0);
      setMeta(res.meta || { total: 0, page, limit: 20, totalPages: 1 });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [page, filterMode]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  async function handleMarkRead(item) {
    if (!item.isRead) {
      try {
        const res = await notificationsApi.markAsRead(item._id);
        setItems((prev) =>
          prev.map((n) => (n._id === item._id ? { ...n, isRead: true, readAt: res.notification?.readAt || new Date().toISOString() } : n))
        );
        setUnreadCount(typeof res.unreadCount === 'number' ? res.unreadCount : (c) => Math.max(0, c - 1));
      } catch (err) {
        setError(getApiErrorMessage(err, 'Unable to mark notification as read.'));
        return;
      }
    }

    const target = resolveNotificationTarget(item, user?.role);
    if (target) {
      navigate(target);
    }
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    setError('');
    try {
      await notificationsApi.markAllAsRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || new Date().toISOString() })));
      setUnreadCount(0);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to mark all notifications as read.'));
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <section className="dashboard-content">
      <PageHeader
        eyebrow="Communication & Alerts"
        title="Notifications"
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Notifications' }]}
        actions={
          <>
            <button type="button" className="btn btn-secondary" onClick={loadNotifications} disabled={loading}>
              <RefreshCw size={15} />
              <span>Refresh</span>
            </button>
            <button type="button" className="btn btn-primary" onClick={handleMarkAllRead} disabled={unreadCount === 0 || markingAll}>
              <CheckCheck size={16} />
              <span>{markingAll ? 'Updating...' : `Mark all read (${unreadCount})`}</span>
            </button>
          </>
        }
      />

      {error && <div className="alert-banner alert-error" role="alert">{error}</div>}

      <div className="card-panel" style={{ padding: 16 }}>
        <div className="tab-bar">
          <button
            type="button"
            className={`tab-button ${filterMode === 'all' ? 'active' : ''}`}
            onClick={() => { setFilterMode('all'); setPage(1); }}
          >
            All notifications
          </button>
          <button
            type="button"
            className={`tab-button ${filterMode === 'unread' ? 'active' : ''}`}
            onClick={() => { setFilterMode('unread'); setPage(1); }}
          >
            Unread ({unreadCount})
          </button>
        </div>

        {loading ? (
          <div className="panel-state">
            <span className="spinner" />
            <span>Loading notifications...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="panel-state">
            <Bell size={22} />
            <span>{filterMode === 'unread' ? 'No unread notifications.' : 'No notifications found.'}</span>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Notification</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Received</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <strong>{item.title}</strong>
                      <span className="subtext">{item.message}</span>
                    </td>
                    <td style={{ textTransform: 'capitalize' }}>
                      {String(item.type || 'general').replace(/_/g, ' ')}
                    </td>
                    <td>
                      <StatusBadge status={item.isRead ? 'active' : 'pending'} label={item.isRead ? 'Read' : 'Unread'} />
                    </td>
                    <td>{new Date(item.createdAt).toLocaleString()}</td>
                    <td>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleMarkRead(item)}>
                        {item.targetRoute ? 'Open' : item.isRead ? 'View' : 'Mark read'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination meta={meta} onPageChange={setPage} />
      </div>
    </section>
  );
}
