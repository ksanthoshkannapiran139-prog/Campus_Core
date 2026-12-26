import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure } from '../../routes/navigation.js';
import { batchesApi, coursesApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const EMPTY_FORM = { name: '', course: '', startYear: 2025, endYear: 2028, currentSemester: 1, isActive: true };

export function BatchesPage() {
  const { user } = useAuth();
  const canEdit = canManageStructure(user?.role);
  const list = useResourceList(batchesApi.list, { search: '', course: '', isActive: '' });

  const [courses, setCourses] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    coursesApi.list({ limit: 100 }).then((res) => setCourses(res.items || [])).catch(() => {});
  }, []);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, course: courses[0]?._id || '' });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      course: row.course?._id || row.course || '',
      startYear: row.startYear || 2025,
      endYear: row.endYear || 2028,
      currentSemester: row.currentSemester || 1,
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
        startYear: Number(form.startYear),
        endYear: Number(form.endYear),
        currentSemester: Number(form.currentSemester)
      };
      if (editing) {
        await batchesApi.update(editing._id, payload);
        setNotice(`Batch "${form.name}" updated.`);
      } else {
        await batchesApi.create(payload);
        setNotice(`Batch "${form.name}" created.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save batch.'));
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
      await batchesApi.remove(deleteTarget._id);
      setNotice(`Batch "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete batch.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'name', label: 'Batch', render: (row) => <strong>{row.name}</strong> },
    { key: 'course', label: 'Course', render: (row) => row.course ? `${row.course.code} - ${row.course.name}` : '—' },
    { key: 'years', label: 'Years', render: (row) => `${row.startYear} – ${row.endYear}` },
    { key: 'currentSemester', label: 'Current Semester', render: (row) => `Semester ${row.currentSemester}` },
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
          <h1>Batches</h1>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            <span>Add batch</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search batch name..."
          filters={[
            {
              key: 'course',
              label: 'Courses',
              value: list.filters.course,
              onChange: (val) => list.updateFilter('course', val),
              options: courses.map((c) => ({ value: c._id, label: `${c.code} - ${c.name}` }))
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit batch' : 'Add batch'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="batch-name">Batch name</label>
            <input id="batch-name" required placeholder="2025-2028" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="batch-course">Course</label>
            <select id="batch-course" required value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })}>
              <option value="">Select course</option>
              {courses.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="batch-start">Start year</label>
            <input id="batch-start" type="number" min={1990} max={2100} required value={form.startYear} onChange={(e) => setForm({ ...form, startYear: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="batch-end">End year</label>
            <input id="batch-end" type="number" min={1990} max={2110} required value={form.endYear} onChange={(e) => setForm({ ...form, endYear: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="batch-sem">Current semester</label>
            <input id="batch-sem" type="number" min={1} max={20} required value={form.currentSemester} onChange={(e) => setForm({ ...form, currentSemester: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="batch-status">Status</label>
            <select id="batch-status" value={String(form.isActive)} onChange={(e) => setForm({ ...form, isActive: e.target.value === 'true' })}>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Batch"
        message={deleteTarget ? `Delete batch "${deleteTarget.name}"?` : ''}
        confirmLabel="Delete Batch"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
