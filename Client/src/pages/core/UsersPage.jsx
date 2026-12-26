import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { MoreVertical, Pencil, Plus, Trash2, UserCheck, UserX } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageUsers } from '../../routes/navigation.js';
import { usersApi } from '../../services/userService.js';
import { getDashboardSummary } from '../../services/dashboardService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const ALL_ROLES = ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent'];
const EMPTY_CREATE_FORM = {
  name: '',
  email: '',
  password: '',
  role: 'staff',
  isActive: true
};

export function computeDropdownPosition(triggerRect, viewport, menuSize = { width: 196, height: 156 }) {
  const gap = 6;
  const edgePadding = 8;

  const fitsBelow = triggerRect.bottom + gap + menuSize.height <= viewport.height - edgePadding;
  const fitsAbove = triggerRect.top - gap - menuSize.height >= edgePadding;

  const top =
    fitsBelow || !fitsAbove
      ? Math.min(triggerRect.bottom + gap, viewport.height - menuSize.height - edgePadding)
      : Math.max(edgePadding, triggerRect.top - gap - menuSize.height);

  const preferredLeft = triggerRect.right - menuSize.width;
  const left = Math.max(
    edgePadding,
    Math.min(preferredLeft, viewport.width - menuSize.width - edgePadding)
  );

  return { top: Math.round(top), left: Math.round(left) };
}

export function UsersPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canEdit = canManageUsers(user?.role);
  const isSuperAdmin = user?.role === 'super_admin';

  const list = useResourceList(usersApi.list, { search: '', role: '', isActive: '' });

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);

  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', role: 'staff', isActive: true });

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [menuState, setMenuState] = useState(null); // { row, top, left }
  const portalMenuRef = useRef(null);
  const activeTriggerRef = useRef(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const assignableRoles = isSuperAdmin
    ? ALL_ROLES
    : ['hod', 'staff', 'student', 'parent'];

  useEffect(() => {
    if (canEdit && searchParams.get('action') === 'create') {
      setCreateForm({
        ...EMPTY_CREATE_FORM,
        role: isSuperAdmin ? 'admin' : 'staff'
      });
      setFormError('');
      setCreateOpen(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('action');
      setSearchParams(nextParams, { replace: true });
    }
  }, [canEdit, isSuperAdmin, searchParams, setSearchParams]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuState(null);
    if (restoreFocus && activeTriggerRef.current) {
      activeTriggerRef.current.focus();
    }
  }, []);

  useEffect(() => {
    if (!menuState) return undefined;

    function handleOutside(event) {
      if (
        portalMenuRef.current?.contains(event.target) ||
        activeTriggerRef.current?.contains(event.target)
      ) {
        return;
      }
      closeMenu(false);
    }

    function handleEscape(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      }
    }

    function handleViewportChange() {
      closeMenu(false);
    }

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [menuState, closeMenu]);

  useEffect(() => {
    if (!menuState || !portalMenuRef.current) return;
    const enabledItems = portalMenuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)');
    if (enabledItems.length > 0) {
      enabledItems[0].focus();
    }
  }, [menuState]);

  function canEditRow(row) {
    if (!canEdit) return false;
    if (!isSuperAdmin && (row.role === 'super_admin' || row.role === 'admin')) {
      return false;
    }
    return true;
  }

  function isSelf(row) {
    const actorId = user?.id || user?._id;
    const rowId = row.id || row._id;
    return Boolean(actorId && rowId && String(actorId) === String(rowId));
  }

  function handleOpenRowMenu(event, row) {
    const rowId = row.id || row._id;
    if (menuState && (menuState.row.id || menuState.row._id) === rowId) {
      closeMenu(false);
      return;
    }
    const triggerEl = event.currentTarget;
    activeTriggerRef.current = triggerEl;
    const rect = triggerEl.getBoundingClientRect();
    const pos = computeDropdownPosition(rect, {
      width: window.innerWidth,
      height: window.innerHeight
    });
    setMenuState({ row, top: pos.top, left: pos.left });
  }

  function handleMenuKeyDown(event) {
    if (!portalMenuRef.current) return;
    const items = [...portalMenuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[currentIndex <= 0 ? items.length - 1 : currentIndex - 1].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (event.key === 'Tab') {
      closeMenu(false);
    }
  }

  async function refreshUsersAndMetrics() {
    await Promise.all([list.reload(), getDashboardSummary().catch(() => null)]);
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      const created = await usersApi.create(createForm);
      setNotice(`Account "${created.email}" created (${created.role}).`);
      setCreateOpen(false);
      await refreshUsersAndMetrics();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to create user account.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    if (!editingUser) return;
    setSubmitting(true);
    setFormError('');
    try {
      const targetId = editingUser.id || editingUser._id;
      const payload = { name: editForm.name };
      if (!isSelf(editingUser)) {
        payload.role = editForm.role;
        payload.isActive = editForm.isActive;
      }
      const updated = await usersApi.update(targetId, payload);
      setNotice(`Updated account "${updated.email}".`);
      setEditingUser(null);
      await refreshUsersAndMetrics();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to update user account.'));
    } finally {
      setSubmitting(false);
    }
  }

  function handleToggleStatus(row, targetActive) {
    closeMenu(false);
    setStatusTarget({ row, targetActive });
  }

  async function executeToggleStatus() {
    if (!statusTarget) return;
    const { row, targetActive } = statusTarget;
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await usersApi.updateStatus(row.id || row._id, targetActive);
      setNotice(`User "${row.email}" ${targetActive ? 'activated' : 'deactivated'}.`);
      setStatusTarget(null);
      await refreshUsersAndMetrics();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to change user status.'));
      setStatusTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(event) {
    event.preventDefault();
    if (!deleteTarget) return;
    setSubmitting(true);
    setFormError('');
    setActionError('');
    try {
      await usersApi.remove(deleteTarget.id || deleteTarget._id);
      setNotice(`User "${deleteTarget.email}" deleted permanently.`);
      setDeleteTarget(null);
      await refreshUsersAndMetrics();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to delete user account.'));
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    {
      key: 'name',
      label: 'User',
      render: (row) => (
        <div>
          <strong>{row.name}</strong>
          <span className="subtext">{row.email}</span>
        </div>
      )
    },
    {
      key: 'role',
      label: 'Role',
      render: (row) => (
        <span style={{ textTransform: 'capitalize', fontWeight: 500 }}>
          {String(row.role || '').replace(/_/g, ' ')}
        </span>
      )
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => <StatusBadge status={String(row.isActive)} />
    },
    {
      key: 'lastLoginAt',
      label: 'Last Login',
      render: (row) => (row.lastLoginAt ? new Date(row.lastLoginAt).toLocaleString() : 'Never')
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            label: 'Actions',
            render: (row) => {
              const rowId = row.id || row._id;
              const allowed = canEditRow(row);
              const menuOpen = Boolean(menuState && (menuState.row.id || menuState.row._id) === rowId);

              return (
                <div className="row-menu-wrap">
                  <button
                    type="button"
                    className={`icon-button row-menu-trigger ${menuOpen ? 'active' : ''}`}
                    aria-label={`Actions for ${row.name}`}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    disabled={!allowed}
                    onClick={(e) => handleOpenRowMenu(e, row)}
                  >
                    <MoreVertical size={16} aria-hidden="true" />
                  </button>
                </div>
              );
            }
          }
        ]
      : [])
  ];

  const activeMenuRow = menuState?.row || null;
  const activeMenuIsSelf = activeMenuRow ? isSelf(activeMenuRow) : false;

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>User &amp; Role Management</h1>
        </div>
        {canEdit && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setCreateForm({
                ...EMPTY_CREATE_FORM,
                role: isSuperAdmin ? 'admin' : 'staff'
              });
              setFormError('');
              setCreateOpen(true);
            }}
          >
            <Plus size={16} />
            <span>Create user</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search by name or email..."
          filters={[
            {
              key: 'role',
              label: 'Role',
              value: list.filters.role,
              onChange: (val) => list.updateFilter('role', val),
              options: ALL_ROLES.map((r) => ({ value: r, label: r.replace(/_/g, ' ') }))
            },
            {
              key: 'isActive',
              label: 'Status',
              value: list.filters.isActive,
              onChange: (val) => list.updateFilter('isActive', val),
              options: [
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' }
              ]
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable
          columns={columns}
          rows={list.items.map((item) => ({ ...item, _id: item.id || item._id }))}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
        />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      {activeMenuRow &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={portalMenuRef}
            className="row-menu-dropdown"
            role="menu"
            aria-label={`User actions for ${activeMenuRow.email}`}
            style={{ top: `${menuState.top}px`, left: `${menuState.left}px` }}
            onKeyDown={handleMenuKeyDown}
          >
            <button
              type="button"
              role="menuitem"
              className="row-menu-item"
              onClick={() => {
                const target = activeMenuRow;
                closeMenu(false);
                setFormError('');
                setEditingUser(target);
                setEditForm({
                  name: target.name || '',
                  role: target.role || 'staff',
                  isActive: Boolean(target.isActive)
                });
              }}
            >
              <Pencil size={14} aria-hidden="true" />
              <span>Edit User</span>
            </button>

            {!activeMenuRow.isActive && (
              <button
                type="button"
                role="menuitem"
                className="row-menu-item success"
                onClick={() => handleToggleStatus(activeMenuRow, true)}
              >
                <UserCheck size={14} aria-hidden="true" />
                <span>Activate</span>
              </button>
            )}

            {activeMenuRow.isActive && (
              <button
                type="button"
                role="menuitem"
                className="row-menu-item warning"
                disabled={activeMenuIsSelf}
                title={activeMenuIsSelf ? 'Cannot deactivate your own account' : undefined}
                onClick={() => handleToggleStatus(activeMenuRow, false)}
              >
                <UserX size={14} aria-hidden="true" />
                <span>Deactivate</span>
              </button>
            )}

            <div className="row-menu-divider" role="separator" />

            <button
              type="button"
              role="menuitem"
              className="row-menu-item danger"
              disabled={activeMenuIsSelf}
              title={activeMenuIsSelf ? 'Cannot delete your own account' : undefined}
              onClick={() => {
                const target = activeMenuRow;
                closeMenu(false);
                setFormError('');
                setDeleteTarget(target);
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Delete User</span>
            </button>
          </div>,
          document.body
        )}

      <ModalForm
        open={createOpen}
        title="Create system user account"
        onClose={() => setCreateOpen(false)}
        onSubmit={handleCreateSubmit}
        submitLabel="Create account"
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="usr-name">Full name</label>
            <input
              id="usr-name"
              required
              minLength={2}
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
            />
          </div>
          <div className="form-field">
            <label htmlFor="usr-email">Email</label>
            <input
              id="usr-email"
              type="email"
              required
              value={createForm.email}
              onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
            />
          </div>
          <div className="form-field">
            <label htmlFor="usr-pwd">Initial password (min 8 chars)</label>
            <input
              id="usr-pwd"
              type="password"
              required
              minLength={8}
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
            />
          </div>
          <div className="form-field">
            <label htmlFor="usr-role">Role</label>
            <select
              id="usr-role"
              value={createForm.role}
              onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </div>
          <div className="form-field full-width">
            <span className="subtext">
              Note: Staff, Student, and Parent profiles with academic links should be created via Core Management so linked profile records are created.
            </span>
          </div>
        </div>
      </ModalForm>

      <ModalForm
        open={Boolean(editingUser)}
        title={`Edit user (${editingUser?.email || ''})`}
        onClose={() => setEditingUser(null)}
        onSubmit={handleEditSubmit}
        submitLabel="Save changes"
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="edit-usr-name">Full name</label>
            <input
              id="edit-usr-name"
              required
              minLength={2}
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
            />
          </div>
          {editingUser && !isSelf(editingUser) && (
            <>
              <div className="form-field">
                <label htmlFor="edit-usr-role">Role</label>
                <select
                  id="edit-usr-role"
                  value={editForm.role}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </div>
              <div className="form-field full-width">
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={editForm.isActive}
                    onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
                  />
                  <span>Account Active (deactivating revokes refresh tokens)</span>
                </label>
              </div>
            </>
          )}
        </div>
      </ModalForm>

      <ModalForm
        open={Boolean(deleteTarget)}
        title={`Confirm Permanent Deletion (${deleteTarget?.email || ''})`}
        onClose={() => !submitting && setDeleteTarget(null)}
        onSubmit={handleConfirmDelete}
        submitLabel="Delete Permanently"
        submitting={submitting}
        error={formError}
      >
        <div style={{ display: 'grid', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
            Are you sure you want to permanently delete <strong>{deleteTarget?.name}</strong> ({deleteTarget?.email})?
          </p>
          <p className="subtext" style={{ margin: 0 }}>
            Permanent deletion is blocked automatically if this account has any academic, financial, document, notification, or audit history. Use <strong>Deactivate</strong> instead to preserve records while revoking access.
          </p>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={statusTarget?.targetActive ? 'Activate User Account' : 'Deactivate User Account'}
        message={
          statusTarget
            ? `Are you sure you want to ${statusTarget.targetActive ? 'activate' : 'deactivate'} "${statusTarget.row.email}"?${
                !statusTarget.targetActive ? ' All active refresh sessions will be revoked immediately.' : ''
              }`
            : ''
        }
        confirmLabel={statusTarget?.targetActive ? 'Activate User' : 'Deactivate User'}
        tone={statusTarget?.targetActive ? 'primary' : 'danger'}
        submitting={submitting}
        onConfirm={executeToggleStatus}
        onCancel={() => setStatusTarget(null)}
      />
    </section>
  );
}
