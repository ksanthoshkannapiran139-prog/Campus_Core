import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure, canManageSubjects } from '../../routes/navigation.js';
import { coursesApi, departmentsApi, staffApi, subjectsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const SUBJECT_TYPES = ['theory', 'practical', 'elective', 'lab'];
const EMPTY_FORM = { name: '', code: '', department: '', course: '', semester: 1, credits: 4, type: 'theory', maxMarks: 100, passMarks: 30, isActive: true };

export function SubjectsPage() {
  const { user } = useAuth();
  const canEdit = canManageSubjects(user?.role);
  const canDelete = canManageStructure(user?.role);
  const isHod = user?.role === 'hod';

  const list = useResourceList(subjectsApi.list, { search: '', department: '', course: '', type: '', semester: '' });

  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [hodDeptId, setHodDeptId] = useState('');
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
    coursesApi.list({ limit: 100 }).then((res) => setCourses(res.items || [])).catch(() => {});
    if (isHod) {
      staffApi.getMe().then((me) => {
        const deptId = me.department?._id || me.department || '';
        setHodDeptId(deptId);
      }).catch(() => {});
    }
  }, [isHod]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      department: isHod ? hodDeptId : (departments[0]?._id || ''),
      course: courses[0]?._id || ''
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      code: row.code || '',
      department: row.department?._id || row.department || '',
      course: row.course?._id || row.course || '',
      semester: row.semester || 1,
      credits: row.credits ?? 4,
      type: row.type || 'theory',
      maxMarks: row.maxMarks ?? 100,
      passMarks: row.passMarks ?? 30,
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
        credits: Number(form.credits),
        maxMarks: Number(form.maxMarks),
        passMarks: Number(form.passMarks)
      };
      if (editing) {
        await subjectsApi.update(editing._id, payload);
        setNotice(`Subject "${form.name}" updated.`);
      } else {
        await subjectsApi.create(payload);
        setNotice(`Subject "${form.name}" created.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save subject.'));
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
      await subjectsApi.remove(deleteTarget._id);
      setNotice(`Subject "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete subject.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'code', label: 'Code', render: (row) => <strong>{row.code}</strong> },
    { key: 'name', label: 'Subject', render: (row) => <div><strong>{row.name}</strong><span className="subtext">{row.course?.name || ''}</span></div> },
    { key: 'department', label: 'Department', render: (row) => row.department?.code || '—' },
    { key: 'semester', label: 'Sem / Credits', render: (row) => `Sem ${row.semester} • ${row.credits} cr` },
    { key: 'type', label: 'Type', render: (row) => <StatusBadge status="info" label={row.type} /> },
    { key: 'marks', label: 'Pass / Max', render: (row) => `${row.passMarks} / ${row.maxMarks}` },
    { key: 'isActive', label: 'Status', render: (row) => <StatusBadge status={row.isActive} /> },
    ...(canEdit || canDelete
      ? [{
          key: 'actions',
          label: 'Actions',
          render: (row) => (
            <div className="row-actions">
              {canEdit && <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>}
              {canDelete && <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(row)}>Delete</button>}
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
          <h1>Subjects</h1>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            <span>Add subject</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search subject name or code..."
          filters={[
            {
              key: 'course',
              label: 'Courses',
              value: list.filters.course,
              onChange: (val) => list.updateFilter('course', val),
              options: courses.map((c) => ({ value: c._id, label: c.code }))
            },
            {
              key: 'type',
              label: 'Types',
              value: list.filters.type,
              onChange: (val) => list.updateFilter('type', val),
              options: SUBJECT_TYPES.map((t) => ({ value: t, label: t }))
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit subject' : 'Add subject'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="sub-name">Subject name</label>
            <input id="sub-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sub-code">Subject code</label>
            <input id="sub-code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sub-dept">Department</label>
            <select id="sub-dept" required disabled={isHod} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
              <option value="">Select department</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="sub-course">Course</label>
            <select id="sub-course" required value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })}>
              <option value="">Select course</option>
              {courses.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="sub-sem">Semester</label>
            <input id="sub-sem" type="number" min={1} max={20} required value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sub-credits">Credits</label>
            <input id="sub-credits" type="number" step="0.5" min={0} max={20} required value={form.credits} onChange={(e) => setForm({ ...form, credits: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="sub-type">Paper type</label>
            <select id="sub-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {SUBJECT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="sub-pass">Pass marks (out of {form.maxMarks})</label>
            <input id="sub-pass" type="number" step="0.5" min={0} max={1000} required value={form.passMarks} onChange={(e) => setForm({ ...form, passMarks: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Subject"
        message={deleteTarget ? `Delete subject "${deleteTarget.name}"?` : ''}
        confirmLabel="Delete Subject"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
