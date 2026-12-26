import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure } from '../../routes/navigation.js';
import { batchesApi, sectionsApi, staffApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const EMPTY_FORM = { name: '', batch: '', semester: 1, classAdvisor: '', capacity: 60, room: '', isActive: true };

export function SectionsPage() {
  const { user } = useAuth();
  const canEdit = canManageStructure(user?.role);
  const list = useResourceList(sectionsApi.list, { search: '', batch: '', semester: '', isActive: '' });

  const [batches, setBatches] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    batchesApi.list({ limit: 100 }).then((res) => setBatches(res.items || [])).catch(() => {});
    if (canEdit) {
      staffApi.list({ limit: 100 }).then((res) => setStaffList(res.items || [])).catch(() => {});
    }
  }, [canEdit]);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, batch: batches[0]?._id || '' });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      batch: row.batch?._id || row.batch || '',
      semester: row.semester || 1,
      classAdvisor: row.classAdvisor?._id || row.classAdvisor || '',
      capacity: row.capacity || 60,
      room: row.room || '',
      isActive: row.isActive !== false
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      const payload = {
        ...form,
        semester: Number(form.semester),
        capacity: Number(form.capacity),
        classAdvisor: form.classAdvisor || null
      };
      if (editing) {
        await sectionsApi.update(editing._id, payload);
        setNotice(`Section "${form.name}" updated.`);
      } else {
        await sectionsApi.create(payload);
        setNotice(`Section "${form.name}" created.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save section.'));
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
      await sectionsApi.remove(deleteTarget._id);
      setNotice(`Section "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete section.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'name', label: 'Section', render: (row) => <strong>Section {row.name}</strong> },
    { key: 'batch', label: 'Batch & Course', render: (row) => <div><strong>{row.batch?.name || '—'}</strong><span className="subtext">{row.course?.name || ''}</span></div> },
    { key: 'semester', label: 'Semester', render: (row) => `Sem ${row.semester}` },
    { key: 'advisor', label: 'Class Advisor', render: (row) => row.classAdvisor?.user?.name || 'Unassigned' },
    { key: 'room', label: 'Room / Capacity', render: (row) => `${row.room || '—'} (${row.capacity})` },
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
          <h1>Classes &amp; Sections</h1>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            <span>Add section</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search section or room..."
          filters={[
            {
              key: 'batch',
              label: 'Batches',
              value: list.filters.batch,
              onChange: (val) => list.updateFilter('batch', val),
              options: batches.map((b) => ({ value: b._id, label: `${b.name} (${b.course?.code || ''})` }))
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit section' : 'Add section'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="sec-name">Section name</label>
            <input id="sec-name" required placeholder="A" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sec-batch">Batch</label>
            <select id="sec-batch" required value={form.batch} onChange={(e) => setForm({ ...form, batch: e.target.value })}>
              <option value="">Select batch</option>
              {batches.map((b) => <option key={b._id} value={b._id}>{b.name} ({b.course?.code || ''})</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="sec-sem">Semester</label>
            <input id="sec-sem" type="number" min={1} max={20} required value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sec-cap">Capacity</label>
            <input id="sec-cap" type="number" min={1} max={500} required value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sec-room">Room</label>
            <input id="sec-room" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sec-advisor">Class advisor</label>
            <select id="sec-advisor" value={form.classAdvisor} onChange={(e) => setForm({ ...form, classAdvisor: e.target.value })}>
              <option value="">Unassigned</option>
              {staffList.map((s) => <option key={s._id} value={s._id}>{s.user?.name || s.employeeId} ({s.department?.code || ''})</option>)}
            </select>
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Section"
        message={deleteTarget ? `Delete section "${deleteTarget.name}"?` : ''}
        confirmLabel="Delete Section"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
