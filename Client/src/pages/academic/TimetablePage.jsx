import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageTimetable } from '../../routes/navigation.js';
import { timetablesApi } from '../../services/academicService.js';
import { batchesApi, coursesApi, departmentsApi, sectionsApi, staffApi, subjectsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const EMPTY_FORM = {
  academicYear: '2026-2027',
  section: '',
  subject: '',
  faculty: '',
  dayOfWeek: 'monday',
  periodNumber: 1,
  startTime: '09:00',
  endTime: '09:50',
  room: ''
};

export function TimetablePage() {
  const { user } = useAuth();
  const isStudentOrParent = user?.role === 'student' || user?.role === 'parent';
  const canEdit = canManageTimetable(user?.role);

  const [viewMode, setViewMode] = useState('grid');
  const [myOnly, setMyOnly] = useState(isStudentOrParent);
  const fetchFn = myOnly ? timetablesApi.getMy : timetablesApi.list;

  const list = useResourceList(fetchFn, {
    academicYear: '',
    department: '',
    course: '',
    batch: '',
    section: '',
    dayOfWeek: '',
    limit: 100
  });

  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);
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
    if (isStudentOrParent) return;
    departmentsApi.list({ limit: 100 }).then((r) => setDepartments(r.items || [])).catch(() => {});
    coursesApi.list({ limit: 100 }).then((r) => setCourses(r.items || [])).catch(() => {});
    batchesApi.list({ limit: 100 }).then((r) => setBatches(r.items || [])).catch(() => {});
    sectionsApi.list({ limit: 100 }).then((r) => setSections(r.items || [])).catch(() => {});
    subjectsApi.list({ limit: 100 }).then((r) => setSubjects(r.items || [])).catch(() => {});
    if (canEdit) {
      staffApi.list({ limit: 100, employmentStatus: 'active' }).then((r) => setStaffList(r.items || [])).catch(() => {});
    }
  }, [isStudentOrParent, canEdit]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      section: sections[0]?._id || '',
      subject: subjects[0]?._id || '',
      faculty: staffList[0]?._id || ''
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      academicYear: row.academicYear || '2026-2027',
      section: row.section?._id || row.section || '',
      subject: row.subject?._id || row.subject || '',
      faculty: row.faculty?._id || row.faculty || '',
      dayOfWeek: row.dayOfWeek || 'monday',
      periodNumber: row.periodNumber || 1,
      startTime: row.startTime || '09:00',
      endTime: row.endTime || '09:50',
      room: row.room || ''
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      const payload = { ...form, periodNumber: Number(form.periodNumber) };
      if (editing) {
        await timetablesApi.update(editing._id, payload);
        setNotice('Timetable entry updated.');
      } else {
        await timetablesApi.create(payload);
        setNotice('Timetable entry created.');
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save timetable slot.'));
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
      await timetablesApi.remove(deleteTarget._id);
      setNotice('Timetable entry deleted.');
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete timetable slot.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'day', label: 'Day / Period', render: (row) => <div><strong style={{ textTransform: 'capitalize' }}>{row.dayOfWeek}</strong><span className="subtext">Period {row.periodNumber} ({row.startTime}–{row.endTime})</span></div> },
    { key: 'section', label: 'Section', render: (row) => <div><strong>{row.course?.code || ''} Sec {row.section?.name || '—'}</strong><span className="subtext">{row.batch?.name || ''} • Sem {row.semester}</span></div> },
    { key: 'subject', label: 'Subject', render: (row) => <div><strong>{row.subject?.code || ''}</strong><span className="subtext">{row.subject?.name || ''}</span></div> },
    { key: 'faculty', label: 'Faculty', render: (row) => row.faculty?.user?.name || row.faculty?.employeeId || '—' },
    { key: 'room', label: 'Room', render: (row) => row.room || '—' },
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
          <p className="eyebrow">Academic Management</p>
          <h1>Timetable</h1>
        </div>
        <div className="page-actions">
          {user?.role === 'staff' && (
            <button type="button" className="btn btn-secondary" onClick={() => setMyOnly((v) => !v)}>
              {myOnly ? 'Show Department View' : 'My Schedule Only'}
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => setViewMode((v) => (v === 'grid' ? 'table' : 'grid'))}>
            {viewMode === 'grid' ? 'Table View' : 'Weekly Grid'}
          </button>
          {canEdit && (
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} />
              <span>Add slot</span>
            </button>
          )}
        </div>
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          filters={[
            ...(!isStudentOrParent && !myOnly
              ? [
                  {
                    key: 'department',
                    label: 'Departments',
                    value: list.filters.department,
                    onChange: (val) => list.updateFilter('department', val),
                    options: departments.map((d) => ({ value: d._id, label: d.code }))
                  },
                  {
                    key: 'course',
                    label: 'Courses',
                    value: list.filters.course,
                    onChange: (val) => list.updateFilter('course', val),
                    options: courses.map((c) => ({ value: c._id, label: c.code }))
                  },
                  {
                    key: 'batch',
                    label: 'Batches',
                    value: list.filters.batch,
                    onChange: (val) => list.updateFilter('batch', val),
                    options: batches.map((b) => ({ value: b._id, label: b.name }))
                  },
                  {
                    key: 'section',
                    label: 'Sections',
                    value: list.filters.section,
                    onChange: (val) => list.updateFilter('section', val),
                    options: sections
                      .filter((s) => (!list.filters.department || (s.department?._id || s.department) === list.filters.department)
                        && (!list.filters.course || (s.course?._id || s.course) === list.filters.course)
                        && (!list.filters.batch || (s.batch?._id || s.batch) === list.filters.batch))
                      .map((s) => ({ value: s._id, label: `${s.course?.code || ''} Sem ${s.semester} - ${s.name}` }))
                  }
                ]
              : []),
            {
              key: 'dayOfWeek',
              label: 'Days',
              value: list.filters.dayOfWeek,
              onChange: (val) => list.updateFilter('dayOfWeek', val),
              options: DAYS.map((d) => ({ value: d, label: d.charAt(0).toUpperCase() + d.slice(1) }))
            }
          ]}
          onReset={list.resetFilters}
        />

        {viewMode === 'grid' && !list.loading && !list.error && list.items.length > 0 ? (
          <div className="timetable-grid">
            {DAYS.map((day) => {
              const slots = list.items
                .filter((item) => item.dayOfWeek === day)
                .sort((a, b) => a.periodNumber - b.periodNumber);
              if (list.filters.dayOfWeek && list.filters.dayOfWeek !== day) return null;
              return (
                <div className="day-column" key={day}>
                  <div className="day-header">{day}</div>
                  <div className="slot-list">
                    {slots.length === 0 && <span className="slot-meta">No classes scheduled</span>}
                    {slots.map((slot) => (
                      <div className="slot-card" key={slot._id}>
                        <strong>P{slot.periodNumber}: {slot.subject?.code} — {slot.subject?.name}</strong>
                        <span className="slot-meta">{slot.startTime}–{slot.endTime} • {slot.room || 'Room TBD'}</span>
                        <span className="slot-meta">Sec {slot.section?.name} • {slot.faculty?.user?.name || 'Faculty'}</span>
                        {canEdit && (
                          <div className="row-actions" style={{ marginTop: 4 }}>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(slot)}>Edit</button>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(slot)}>Delete</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        )}

        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit timetable slot' : 'Create timetable slot'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="tt-year">Academic year</label>
            <input id="tt-year" required value={form.academicYear} onChange={(e) => setForm({ ...form, academicYear: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="tt-sec">Section</label>
            <select id="tt-sec" required value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>
              <option value="">Select section</option>
              {sections.map((s) => (
                <option key={s._id} value={s._id}>{s.course?.code || ''} • {s.batch?.name || ''} • Sem {s.semester} • Sec {s.name}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="tt-sub">Subject</label>
            <select id="tt-sub" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })}>
              <option value="">Select subject</option>
              {subjects.map((sub) => (
                <option key={sub._id} value={sub._id}>{sub.code} — {sub.name} (Sem {sub.semester})</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="tt-fac">Faculty</label>
            <select id="tt-fac" required value={form.faculty} onChange={(e) => setForm({ ...form, faculty: e.target.value })}>
              <option value="">Select faculty</option>
              {staffList.map((st) => (
                <option key={st._id} value={st._id}>{st.user?.name || st.employeeId} ({st.department?.code || ''})</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="tt-day">Day of week</label>
            <select id="tt-day" value={form.dayOfWeek} onChange={(e) => setForm({ ...form, dayOfWeek: e.target.value })}>
              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="tt-period">Period number (1–12)</label>
            <input id="tt-period" type="number" min={1} max={12} required value={form.periodNumber} onChange={(e) => setForm({ ...form, periodNumber: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="tt-start">Start time (HH:MM)</label>
            <input id="tt-start" type="time" required value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="tt-end">End time (HH:MM)</label>
            <input id="tt-end" type="time" required value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
          </div>
          <div className="form-field full-width">
            <label htmlFor="tt-room">Room</label>
            <input id="tt-room" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Timetable Slot"
        message="Delete this scheduled timetable slot?"
        confirmLabel="Delete Slot"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
