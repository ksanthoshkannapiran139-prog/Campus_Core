import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  ACADEMIC_ROUTE_ROLES,
  ACTIVE_ROLES,
  CORE_ROUTE_ROLES,
  FINANCE_ROUTE_ROLES
} from '../../routes/navigation.js';
import { notificationsApi } from '../../services/notificationService.js';
import { getApiErrorMessage } from '../../hooks/useResourceList.js';

const ROUTE_ROLE_MAP = {
  '/academic/results': ACADEMIC_ROUTE_ROLES.results,
  '/academic/attendance': ACADEMIC_ROUTE_ROLES.attendance,
  '/core/parents': CORE_ROUTE_ROLES.parents,
  '/finance/fees': FINANCE_ROUTE_ROLES.fees,
  '/campusconnect': ACTIVE_ROLES
};

export function resolveNotificationTarget(notification, role) {
  const target = notification?.targetRoute;
  if (!target) return null;
  const allowedRoles = ROUTE_ROLE_MAP[target];
  if (!allowedRoles || allowedRoles.includes(role)) {
    return target;
  }
  return '/dashboard';
}

export function NotificationCenter() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 15, totalPages: 1, hasNextPage: false, hasPrevPage: false });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');

  const containerRef = useRef(null);

  const loadUnreadCount = useCallback(async () => {
    if (!user) return;
    try {
      const count = await notificationsApi.getUnreadCount();
      setUnreadCount(count);
    } catch {
      // Ignore background count refresh errors
    }
  }, [user]);

  const loadNotifications = useCallback(async (targetPage = page) => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const res = await notificationsApi.list({ page: targetPage, limit: 15 });
      setItems(res.items || []);
      setUnreadCount(res.unreadCount ?? 0);
      setMeta(res.meta || { total: 0, page: targetPage, limit: 15, totalPages: 1 });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [user, page]);

  useEffect(() => {
    loadUnreadCount();
    const interval = setInterval(loadUnreadCount, 60000);
    return () => clearInterval(interval);
  }, [loadUnreadCount]);

  useEffect(() => {
    if (!open) return undefined;
    loadNotifications(page);
    return undefined;
  }, [open, page, loadNotifications]);

  useEffect(() => {
    function handleOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    function handleKey(event) {
      if (event.key === 'Escape' && open) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  async function handleItemClick(item) {
    if (!item.isRead) {
      try {
        const res = await notificationsApi.markAsRead(item._id);
        setItems((prev) =>
          prev.map((n) => (n._id === item._id ? { ...n, isRead: true, readAt: res.notification?.readAt || new Date().toISOString() } : n))
        );
        if (typeof res.unreadCount === 'number') {
          setUnreadCount(res.unreadCount);
        } else {
          setUnreadCount((c) => Math.max(0, c - 1));
        }
      } catch (err) {
        setError(getApiErrorMessage(err, 'Unable to mark notification as read.'));
      }
    }

    const targetPath = resolveNotificationTarget(item, user?.role);
    if (targetPath) {
      setOpen(false);
      navigate(targetPath);
    }
  }

  async function handleMarkSingleRead(event, item) {
    event.stopPropagation();
    if (item.isRead) return;
    try {
      const res = await notificationsApi.markAsRead(item._id);
      setItems((prev) =>
        prev.map((n) => (n._id === item._id ? { ...n, isRead: true, readAt: res.notification?.readAt || new Date().toISOString() } : n))
      );
      if (typeof res.unreadCount === 'number') {
        setUnreadCount(res.unreadCount);
      } else {
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to mark notification as read.'));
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
    <div className="notif-wrap" ref={containerRef}>
      <button
        type="button"
        className="icon-button notif-bell-btn"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        onClick={() => {
          setPage(1);
          setOpen((prev) => !prev);
        }}
      >
        <Bell size={19} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="notif-badge" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section className="notif-drawer" role="region" aria-label="Notification Center">
          <header className="notif-header">
            <div>
              <strong>Notifications</strong>
              <span>{unreadCount} unread</span>
            </div>
            <div className="notif-header-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={unreadCount === 0 || markingAll}
                onClick={handleMarkAllRead}
              >
                <CheckCheck size={14} />
                <span>Mark all read</span>
              </button>
              <button
                type="button"
                className="icon-button"
                style={{ width: 30, height: 30 }}
                aria-label="Refresh notifications"
                onClick={() => loadNotifications(page)}
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                className="icon-button"
                style={{ width: 30, height: 30 }}
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
          </header>

          <div className="notif-body">
            {loading && (
              <div className="global-search-state" role="status">
                <span className="spinner" aria-hidden="true" />
                <span>Loading notifications...</span>
              </div>
            )}

            {!loading && error && (
              <div className="notif-state-box">
                <p className="global-search-error" role="alert" style={{ margin: 0 }}>{error}</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadNotifications(page)}>
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && items.length === 0 && (
              <div className="notif-state-box">
                <strong>No notifications yet</strong>
                <span className="subtext">Important academic and fee updates will appear here.</span>
              </div>
            )}

            {!loading && !error && items.length > 0 && (
              <ul className="notif-list">
                {items.map((item) => (
                  <li key={item._id} className={`notif-item ${item.isRead ? 'read' : 'unread'}`}>
                    <div
                      role="button"
                      tabIndex={0}
                      className="notif-item-content"
                      onClick={() => handleItemClick(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleItemClick(item);
                        }
                      }}
                    >
                      <div className="notif-item-title-row">
                        <span className={`notif-dot ${item.isRead ? 'read' : ''}`} aria-hidden="true" />
                        <strong>{item.title}</strong>
                      </div>
                      <p className="notif-item-msg">{item.message}</p>
                      <span className="notif-item-time">
                        {new Date(item.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {!item.isRead && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm notif-read-btn"
                        onClick={(e) => handleMarkSingleRead(e, item)}
                      >
                        Mark read
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!loading && meta.totalPages > 1 && (
            <footer className="notif-footer">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!meta.hasPrevPage}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Newer
              </button>
              <span className="subtext">Page {meta.page} of {meta.totalPages}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!meta.hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Older
              </button>
            </footer>
          )}
        </section>
      )}
    </div>
  );
}
