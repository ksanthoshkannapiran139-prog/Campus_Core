import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure } from '../../routes/navigation.js';
import { coursesApi, departmentsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const DEGREE_TYPES = ['UG', 'PG', 'Diploma', 'Certificate'];
const EMPTY_FORM = { name: '', code: '', department: '', degreeType: 'UG', durationYears: 3, totalSemesters: 6, description: '', isActive: true };

export function CoursesPage() {
  const { user } = useAuth();
  const canEdit = canManageStructure(user?.role);
  const list = useResourceList(coursesApi.list, { search: '', department: '', degreeType: '', isActive: '' });

  const [departments, setDepartments] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    departmentsApi.list({ limit: 100 }).then((res) => setDepartments(res.items || [])).catch(() => {});
  }, []);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, department: departments[0]?._id || '' });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      code: row.code || '',
      department: row.department?._id || row.department || '',
      degreeType: row.degreeType || 'UG',
      durationYears: row.durationYears || 3,
      totalSemesters: row.totalSemesters || 6,
      description: row.description || '',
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
        durationYears: Number(form.durationYears),
        totalSemesters: Number(form.totalSemesters)
      };
      if (editing) {
        await coursesApi.update(editing._id, payload);
        setNotice(`Course "${form.name}" updated.`);
      } else {
        await coursesApi.create(payload);
        setNotice(`Course "${form.name}" created.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save course.'));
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
      await coursesApi.remove(deleteTarget._id);
      setNotice(`Course "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete course.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'code', label: 'Code', render: (row) => <strong>{row.code}</strong> },
    { key: 'name', label: 'Course', render: (row) => <div><strong>{row.name}</strong>{row.description && <span className="subtext">{row.description}</span>}</div> },
    { key: 'department', label: 'Department', render: (row) => row.department?.name || '—' },
    { key: 'degreeType', label: 'Degree', render: (row) => row.degreeType },
    { key: 'duration', label: 'Duration', render: (row) => `${row.durationYears} yrs / ${row.totalSemesters} sems` },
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
          <h1>Courses</h1>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            <span>Add course</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search course name or code..."
          filters={[
            {
              key: 'department',
              label: 'Departments',
              value: list.filters.department,
              onChange: (val) => list.updateFilter('department', val),
              options: departments.map((d) => ({ value: d._id, label: `${d.code} - ${d.name}` }))
            },
            {
              key: 'degreeType',
              label: 'Degree Types',
              value: list.filters.degreeType,
              onChange: (val) => list.updateFilter('degreeType', val),
              options: DEGREE_TYPES.map((t) => ({ value: t, label: t }))
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit course' : 'Add course'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="course-name">Course name</label>
            <input id="course-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="course-code">Code</label>
            <input id="course-code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="course-dept">Department</label>
            <select id="course-dept" required value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
              <option value="">Select department</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="course-degree">Degree type</label>
            <select id="course-degree" value={form.degreeType} onChange={(e) => setForm({ ...form, degreeType: e.target.value })}>
              {DEGREE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="course-years">Duration (years)</label>
            <input id="course-years" type="number" min={1} max={10} required value={form.durationYears} onChange={(e) => setForm({ ...form, durationYears: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="course-sems">Total semesters</label>
            <input id="course-sems" type="number" min={1} max={20} required value={form.totalSemesters} onChange={(e) => setForm({ ...form, totalSemesters: e.target.value })} />
          </div>
          <div className="form-field full-width">
            <label htmlFor="course-desc">Description</label>
            <textarea id="course-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Course"
        message={deleteTarget ? `Delete course "${deleteTarget.name}"?` : ''}
        confirmLabel="Delete Course"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
