import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageCalendar } from '../../routes/navigation.js';
import { calendarApi, examinationsApi } from '../../services/academicService.js';
import { departmentsApi, staffApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const EVENT_TYPES = ['holiday', 'exam', 'academic', 'event', 'deadline'];
const EMPTY_FORM = {
  title: '',
  description: '',
  eventType: 'academic',
  startDate: '',
  endDate: '',
  academicYear: '2026-2027',
  department: '',
  isAllDay: true
};

export function AcademicCalendarPage() {
  const { user } = useAuth();
  const canEdit = canManageCalendar(user?.role);
  const isHod = user?.role === 'hod';

  const list = useResourceList(calendarApi.list, { eventType: '', department: '', academicYear: '' });

  const [departments, setDepartments] = useState([]);
  const [hodDeptId, setHodDeptId] = useState('');
  const [examSchedules, setExamSchedules] = useState([]);
  const [showExams, setShowExams] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    departmentsApi.list({ limit: 100 }).then((r) => setDepartments(r.items || [])).catch(() => {});
    examinationsApi.list({ limit: 50 }).then((r) => setExamSchedules(r.items || [])).catch(() => {});
    if (isHod) {
      staffApi.getMe().then((me) => setHodDeptId(me.department?._id || me.department || '')).catch(() => {});
    }
  }, [isHod]);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, department: isHod ? hodDeptId : '' });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      title: row.title || '',
      description: row.description || '',
      eventType: row.eventType || 'academic',
      startDate: row.startDate ? String(row.startDate).slice(0, 10) : '',
      endDate: row.endDate ? String(row.endDate).slice(0, 10) : '',
      academicYear: row.academicYear || '2026-2027',
      department: row.department?._id || row.department || '',
      isAllDay: row.isAllDay !== false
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
        department: form.department || null
      };
      if (editing) {
        await calendarApi.update(editing._id, payload);
        setNotice(`Event "${form.title}" updated.`);
      } else {
        await calendarApi.create(payload);
        setNotice(`Event "${form.title}" created.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save calendar event.'));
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
      await calendarApi.remove(deleteTarget._id);
      setNotice(`Event "${deleteTarget.title}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete event.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'dates', label: 'Dates', render: (row) => `${String(row.startDate).slice(0, 10)} → ${String(row.endDate).slice(0, 10)}` },
    { key: 'title', label: 'Event', render: (row) => <div><strong>{row.title}</strong>{row.description && <span className="subtext">{row.description}</span>}</div> },
    { key: 'eventType', label: 'Type', render: (row) => <StatusBadge status="info" label={row.eventType} /> },
    { key: 'scope', label: 'Scope', render: (row) => row.department?.name || 'College-wide' },
    ...(canEdit
      ? [{
          key: 'actions',
          label: 'Actions',
          render: (row) => {
            const canModifyRow = !isHod || (row.department && (row.department._id || row.department) === hodDeptId);
            return canModifyRow ? (
              <div className="row-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(row)}>Delete</button>
              </div>
            ) : <span className="subtext">College-wide</span>;
          }
        }]
      : [])
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Academic Management</p>
          <h1>Academic Calendar</h1>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setShowExams((v) => !v)}>
            {showExams ? 'Hide Exam Windows' : 'Show Exam Windows'}
          </button>
          {canEdit && (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} />
              <span>Add event</span>
            </button>
          )}
        </div>
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel" style={{ marginBottom: 16 }}>
        <FilterBar
          filters={[
            {
              key: 'eventType',
              label: 'Event Types',
              value: list.filters.eventType,
              onChange: (val) => list.updateFilter('eventType', val),
              options: EVENT_TYPES.map((t) => ({ value: t, label: t }))
            },
            {
              key: 'department',
              label: 'Departments',
              value: list.filters.department,
              onChange: (val) => list.updateFilter('department', val),
              options: departments.map((d) => ({ value: d._id, label: d.name }))
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      {showExams && examSchedules.length > 0 && (
        <div className="card-panel" style={{ padding: 18 }}>
          <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Scheduled Examination Windows</h2>
          <div style={{ display: 'grid', gap: 8 }}>
            {examSchedules.map((ex) => (
              <div key={ex._id} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)', fontSize: 13 }}>
                <span><strong>{ex.code} — {ex.name}</strong> ({ex.batch?.name || ''})</span>
                <span>{String(ex.startDate).slice(0, 10)} → {String(ex.endDate).slice(0, 10)} <StatusBadge status={ex.status} /></span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit calendar event' : 'Create calendar event'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="cal-title">Title</label>
            <input id="cal-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="cal-type">Event type</label>
            <select id="cal-type" value={form.eventType} onChange={(e) => setForm({ ...form, eventType: e.target.value })}>
              {EVENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="cal-start">Start date</label>
            <input id="cal-start" type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="cal-end">End date</label>
            <input id="cal-end" type="date" required value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="cal-year">Academic year</label>
            <input id="cal-year" required value={form.academicYear} onChange={(e) => setForm({ ...form, academicYear: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="cal-dept">Department scope</label>
            <select id="cal-dept" disabled={isHod} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
              {!isHod && <option value="">College-wide</option>}
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </div>
          <div className="form-field full-width">
            <label htmlFor="cal-desc">Description</label>
            <textarea id="cal-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Calendar Event"
        message={deleteTarget ? `Delete calendar event "${deleteTarget.title}"?` : ''}
        confirmLabel="Delete Event"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
