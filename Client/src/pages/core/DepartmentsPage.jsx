import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure } from '../../routes/navigation.js';
import { departmentsApi, staffApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const EMPTY_FORM = { name: '', code: '', description: '', hod: '', isActive: true };

export function DepartmentsPage() {
  const { user } = useAuth();
  const canEdit = canManageStructure(user?.role);
  const list = useResourceList(departmentsApi.list, { search: '', isActive: '' });

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [deptStaff, setDeptStaff] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  async function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDeptStaff([]);
    setFormError('');
    setModalOpen(true);
  }

  async function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      code: row.code || '',
      description: row.description || '',
      hod: row.hod?._id || row.hod || '',
      isActive: row.isActive !== false
    });
    setFormError('');
    setModalOpen(true);
    try {
      const res = await staffApi.list({ department: row._id, limit: 100 });
      setDeptStaff(res.items || []);
    } catch {
      setDeptStaff([]);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      if (editing) {
        await departmentsApi.update(editing._id, {
          name: form.name,
          code: form.code,
          description: form.description,
          hod: form.hod || null,
          isActive: form.isActive
        });
        setNotice(`Department "${form.name}" updated.`);
      } else {
        await departmentsApi.create({
          name: form.name,
          code: form.code,
          description: form.description,
          isActive: form.isActive
        });
        setNotice(`Department "${form.name}" created.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save department.'));
    } finally {
      setSubmitting(false);
    }
  }

  function handleDelete(row) {
    setDeleteTarget(row);
  }

  async function executeDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await departmentsApi.remove(deleteTarget._id);
      setNotice(`Department "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete department.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'code', label: 'Code', render: (row) => <strong>{row.code}</strong> },
    {
      key: 'name',
      label: 'Department',
      render: (row) => (
        <div>
          <strong>{row.name}</strong>
          {row.description && <span className="subtext">{row.description}</span>}
        </div>
      )
    },
    {
      key: 'hod',
      label: 'HOD',
      render: (row) => row.hod?.user?.name ? `${row.hod.user.name} (${row.hod.employeeId})` : '—'
    },
    { key: 'isActive', label: 'Status', render: (row) => <StatusBadge status={row.isActive} /> },
    ...(canEdit
      ? [{
          key: 'actions',
          label: 'Actions',
          render: (row) => (
            <div className="row-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(row)}>Delete</button>
            </div>
          )
        }]
      : [])
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Core Management</p>
          <h1>Departments</h1>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            <span>Add department</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search name or code..."
          filters={[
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

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit department' : 'Add department'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="dept-name">Department name</label>
            <input id="dept-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="dept-code">Code</label>
            <input id="dept-code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          </div>
          {editing && (
            <div className="form-field">
              <label htmlFor="dept-hod">Assign HOD</label>
              <select id="dept-hod" value={form.hod} onChange={(e) => setForm({ ...form, hod: e.target.value })}>
                <option value="">Unassigned</option>
                {deptStaff.map((s) => (
                  <option key={s._id} value={s._id}>{s.user?.name || s.employeeId} ({s.employeeId})</option>
                ))}
              </select>
            </div>
          )}
          <div className="form-field">
            <label htmlFor="dept-status">Status</label>
            <select id="dept-status" value={String(form.isActive)} onChange={(e) => setForm({ ...form, isActive: e.target.value === 'true' })}>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </div>
          <div className="form-field full-width">
            <label htmlFor="dept-desc">Description</label>
            <textarea id="dept-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Department"
        message={deleteTarget ? `Delete department "${deleteTarget.name}"?` : ''}
        confirmLabel="Delete Department"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
