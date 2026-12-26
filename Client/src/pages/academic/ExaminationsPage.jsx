import { useEffect, useState } from 'react';
import { Eye, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageExaminations } from '../../routes/navigation.js';
import { examinationsApi } from '../../services/academicService.js';
import { batchesApi, subjectsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const EXAM_TYPES = ['semester_compiled', 'cia1', 'cia2', 'model_practical', 'main_practical', 'end_semester'];
const EXAM_STATUSES = ['scheduled', 'ongoing', 'completed', 'published'];
const EMPTY_FORM = {
  name: '',
  code: '',
  examType: 'semester_compiled',
  academicYear: '2026-2027',
  batch: '',
  semester: 1,
  startDate: '',
  endDate: '',
  status: 'scheduled',
  requireInternalAssessmentPass: false,
  schedules: [{ subject: '', examDate: '', startTime: '', endTime: '', room: '' }]
};

export function ExaminationsPage() {
  const { user } = useAuth();
  const canEdit = canManageExaminations(user?.role);

  const list = useResourceList(examinationsApi.list, { search: '', batch: '', status: '', examType: '' });

  const [batches, setBatches] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [viewingExam, setViewingExam] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    batchesApi.list({ limit: 100 }).then((r) => setBatches(r.items || [])).catch(() => {});
    subjectsApi.list({ limit: 100 }).then((r) => setSubjects(r.items || [])).catch(() => {});
  }, []);

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      batch: batches[0]?._id || '',
      schedules: [{ subject: subjects[0]?._id || '', examDate: '', startTime: '', endTime: '', room: '' }]
    });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.name || '',
      code: row.code || '',
      examType: row.examType || 'semester_compiled',
      academicYear: row.academicYear || '2026-2027',
      batch: row.batch?._id || row.batch || '',
      semester: row.semester || 1,
      startDate: row.startDate ? String(row.startDate).slice(0, 10) : '',
      endDate: row.endDate ? String(row.endDate).slice(0, 10) : '',
      status: row.status || 'scheduled',
      requireInternalAssessmentPass: Boolean(row.requireInternalAssessmentPass),
      schedules: (row.schedules || []).map((s) => ({
        subject: s.subject?._id || s.subject || '',
        examDate: s.examDate ? String(s.examDate).slice(0, 10) : '',
        startTime: s.startTime || '',
        endTime: s.endTime || '',
        room: s.room || ''
      }))
    });
    setFormError('');
    setModalOpen(true);
  }

  function cleanScheduleRow(row) {
    const cleaned = { subject: row.subject };
    if (row.examDate) cleaned.examDate = row.examDate;
    if (row.startTime) cleaned.startTime = row.startTime;
    if (row.endTime) cleaned.endTime = row.endTime;
    if (row.room) cleaned.room = row.room;
    return cleaned;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      const cleanedSchedules = form.schedules.map(cleanScheduleRow);
      if (editing) {
        await examinationsApi.update(editing._id, {
          name: form.name,
          status: form.status,
          startDate: form.startDate,
          endDate: form.endDate,
          requireInternalAssessmentPass: form.requireInternalAssessmentPass,
          schedules: cleanedSchedules
        });
        setNotice(`Examination "${form.name}" updated.`);
      } else {
        await examinationsApi.create({
          ...form,
          semester: Number(form.semester),
          schedules: cleanedSchedules
        });
        setNotice(`Examination "${form.name}" created.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save examination.'));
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
      await examinationsApi.remove(deleteTarget._id);
      setNotice(`Examination "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete examination.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const columns = [
    { key: 'code', label: 'Code', render: (row) => <strong>{row.code}</strong> },
    { key: 'name', label: 'Examination', render: (row) => <div><strong>{row.name}</strong><span className="subtext">{row.course?.code || ''} • {row.batch?.name || ''} • Sem {row.semester}</span></div> },
    { key: 'dates', label: 'Dates', render: (row) => `${String(row.startDate).slice(0, 10)} → ${String(row.endDate).slice(0, 10)}` },
    { key: 'schedules', label: 'Subjects', render: (row) => `${row.schedules?.length || 0} paper(s)` },
    { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="row-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewingExam(row)}>
            <Eye size={13} />
            <span>Schedules</span>
          </button>
          {canEdit && row.status !== 'published' && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(row)}>Delete</button>
            </>
          )}
        </div>
      )
    }
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Academic Management</p>
          <h1>Examinations</h1>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            <span>Create examination</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search exam name or code..."
          filters={[
            {
              key: 'batch',
              label: 'Batches',
              value: list.filters.batch,
              onChange: (val) => list.updateFilter('batch', val),
              options: batches.map((b) => ({ value: b._id, label: `${b.name} (${b.course?.code || ''})` }))
            },
            {
              key: 'status',
              label: 'Status',
              value: list.filters.status,
              onChange: (val) => list.updateFilter('status', val),
              options: EXAM_STATUSES.map((s) => ({ value: s, label: s }))
            }
          ]}
          onReset={list.resetFilters}
        />
        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={Boolean(viewingExam)}
        title={`Schedules: ${viewingExam?.name || ''}`}
        onClose={() => setViewingExam(null)}
        onSubmit={(e) => { e.preventDefault(); setViewingExam(null); }}
        hideFooter
      >
        <p className="subtext" style={{ marginTop: 0, marginBottom: 12 }}>
          Individual assessment pass mark: <strong>30 / 75</strong> • Final subject pass mark: <strong>30 / 100</strong>
        </p>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Paper Mode</th>
                <th>Assessments (75 each)</th>
                <th>Date &amp; Time</th>
              </tr>
            </thead>
            <tbody>
              {(viewingExam?.schedules || []).map((s, idx) => (
                <tr key={idx}>
                  <td><strong>{s.subject?.code || 'Subject'}</strong><span className="subtext">{s.subject?.name || ''}</span></td>
                  <td><StatusBadge status="info" label={s.paperCategory} /></td>
                  <td>{(s.allowedAssessments || []).join(', ')}</td>
                  <td>{s.examDate ? String(s.examDate).slice(0, 10) : 'TBD'} {s.startTime ? `(${s.startTime}–${s.endTime})` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ModalForm>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit examination' : 'Create examination'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="ex-name">Examination name</label>
            <input id="ex-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="ex-code">Code</label>
            <input id="ex-code" required disabled={Boolean(editing)} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="ex-year">Academic year</label>
            <input id="ex-year" required disabled={Boolean(editing)} value={form.academicYear} onChange={(e) => setForm({ ...form, academicYear: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="ex-batch">Batch</label>
            <select id="ex-batch" required disabled={Boolean(editing)} value={form.batch} onChange={(e) => setForm({ ...form, batch: e.target.value })}>
              <option value="">Select batch</option>
              {batches.map((b) => <option key={b._id} value={b._id}>{b.name} ({b.course?.code || ''})</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="ex-sem">Semester</label>
            <input id="ex-sem" type="number" min={1} max={20} required disabled={Boolean(editing)} value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="ex-type">Exam type</label>
            <select id="ex-type" disabled={Boolean(editing)} value={form.examType} onChange={(e) => setForm({ ...form, examType: e.target.value })}>
              {EXAM_TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="ex-start">Start date</label>
            <input id="ex-start" type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="ex-end">End date</label>
            <input id="ex-end" type="date" required value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="ex-status">Status</label>
            <select id="ex-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {EXAM_STATUSES.filter((s) => s !== 'published').map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-field" style={{ justifyContent: 'center' }}>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={form.requireInternalAssessmentPass}
                onChange={(e) => setForm({ ...form, requireInternalAssessmentPass: e.target.checked })}
              />
              <span>Require internal pass (30/75)</span>
            </label>
          </div>
        </div>

        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}>Subject Schedules</strong>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setForm({ ...form, schedules: [...form.schedules, { subject: subjects[0]?._id || '', examDate: '', startTime: '', endTime: '', room: '' }] })}
            >
              Add subject
            </button>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {form.schedules.map((sch, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 1fr auto', gap: 8, alignItems: 'center' }}>
                <select
                  className="filter-select"
                  required
                  value={sch.subject}
                  onChange={(e) => {
                    const next = [...form.schedules];
                    next[idx] = { ...next[idx], subject: e.target.value };
                    setForm({ ...form, schedules: next });
                  }}
                >
                  <option value="">Select subject</option>
                  {subjects.map((sub) => <option key={sub._id} value={sub._id}>{sub.code} — {sub.name} ({sub.type})</option>)}
                </select>
                <input
                  type="date"
                  className="filter-select"
                  value={sch.examDate}
                  onChange={(e) => {
                    const next = [...form.schedules];
                    next[idx] = { ...next[idx], examDate: e.target.value };
                    setForm({ ...form, schedules: next });
                  }}
                />
                <input
                  className="filter-select"
                  placeholder="Room"
                  value={sch.room}
                  onChange={(e) => {
                    const next = [...form.schedules];
                    next[idx] = { ...next[idx], room: e.target.value };
                    setForm({ ...form, schedules: next });
                  }}
                />
                {form.schedules.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setForm({ ...form, schedules: form.schedules.filter((_, i) => i !== idx) })}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Examination"
        message={deleteTarget ? `Delete examination "${deleteTarget.name}"?` : ''}
        confirmLabel="Delete Examination"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
