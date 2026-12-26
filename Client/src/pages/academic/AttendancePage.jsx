import { useCallback, useEffect, useState } from 'react';
import { Lock, Plus, Unlock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canLockAttendance, canMarkAttendance } from '../../routes/navigation.js';
import { attendanceApi } from '../../services/academicService.js';
import { sectionsApi, studentsApi, subjectsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const ATT_STATUSES = ['present', 'absent', 'late', 'excused'];

export function AttendancePage() {
  const { user } = useAuth();
  const isStudentOrParent = user?.role === 'student' || user?.role === 'parent';
  const canMark = canMarkAttendance(user?.role);
  const canLock = canLockAttendance(user?.role);

  const [tab, setTab] = useState(isStudentOrParent ? 'summary' : 'sessions');
  const sessions = useResourceList(attendanceApi.list, { section: '', subject: '', date: '', isLocked: '' }, !isStudentOrParent);

  const [summaryData, setSummaryData] = useState([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  const [sections, setSections] = useState([]);
  const [subjects, setSubjects] = useState([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSession, setEditingSession] = useState(null);
  const [formMeta, setFormMeta] = useState({ date: new Date().toISOString().slice(0, 10), section: '', subject: '', periodNumber: 1 });
  const [records, setRecords] = useState([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError('');
    try {
      const data = await attendanceApi.summary({
        section: sessions.filters.section || undefined,
        subject: sessions.filters.subject || undefined
      });
      setSummaryData(data?.students || []);
    } catch (err) {
      setSummaryError(getApiErrorMessage(err, 'Unable to load attendance summary.'));
    } finally {
      setSummaryLoading(false);
    }
  }, [sessions.filters.section, sessions.filters.subject]);

  useEffect(() => {
    if (tab === 'summary') {
      loadSummary();
    }
  }, [tab, loadSummary]);

  useEffect(() => {
    if (isStudentOrParent) return;
    sectionsApi.list({ limit: 100 }).then((r) => setSections(r.items || [])).catch(() => {});
    subjectsApi.list({ limit: 100 }).then((r) => setSubjects(r.items || [])).catch(() => {});
  }, [isStudentOrParent]);

  async function loadSectionRoster(sectionId) {
    if (!sectionId) {
      setRecords([]);
      return;
    }
    setLoadingRoster(true);
    try {
      const res = await studentsApi.list({ section: sectionId, academicStatus: 'active', limit: 100 });
      setRecords((res.items || []).map((stu) => ({
        student: stu._id,
        rollNumber: stu.rollNumber,
        name: stu.user?.name || '',
        status: 'present',
        remarks: ''
      })));
    } catch {
      setRecords([]);
    } finally {
      setLoadingRoster(false);
    }
  }

  function openCreate() {
    const firstSec = sections[0]?._id || '';
    setEditingSession(null);
    setFormMeta({ date: new Date().toISOString().slice(0, 10), section: firstSec, subject: subjects[0]?._id || '', periodNumber: 1 });
    setFormError('');
    setModalOpen(true);
    loadSectionRoster(firstSec);
  }

  function openEdit(session) {
    if (session.isLocked) return;
    setEditingSession(session);
    setFormMeta({
      date: session.date ? String(session.date).slice(0, 10) : '',
      section: session.section?._id || session.section || '',
      subject: session.subject?._id || session.subject || '',
      periodNumber: session.periodNumber || 1
    });
    setRecords((session.records || []).map((r) => ({
      student: r.student?._id || r.student,
      rollNumber: r.student?.rollNumber || '',
      name: r.student?.user?.name || '',
      status: r.status,
      remarks: r.remarks || ''
    })));
    setFormError('');
    setModalOpen(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      const cleanRecords = records.map(({ student, status, remarks }) => ({ student, status, remarks }));
      if (editingSession) {
        await attendanceApi.update(editingSession._id, { records: cleanRecords });
        setNotice('Attendance session updated.');
      } else {
        await attendanceApi.create({
          date: formMeta.date,
          section: formMeta.section,
          subject: formMeta.subject,
          periodNumber: Number(formMeta.periodNumber),
          records: cleanRecords
        });
        setNotice('Attendance marked.');
      }
      setModalOpen(false);
      await sessions.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save attendance.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLockToggle(session) {
    setActionError('');
    setNotice('');
    try {
      await attendanceApi.setLock(session._id, !session.isLocked);
      setNotice(session.isLocked ? 'Attendance unlocked.' : 'Attendance locked.');
      await sessions.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to change lock state.'));
    }
  }

  const sessionColumns = [
    { key: 'date', label: 'Date / Period', render: (row) => <div><strong>{String(row.date).slice(0, 10)}</strong><span className="subtext">Period {row.periodNumber}</span></div> },
    { key: 'section', label: 'Section & Subject', render: (row) => <div><strong>Sec {row.section?.name || '—'}</strong><span className="subtext">{row.subject?.code} — {row.subject?.name}</span></div> },
    { key: 'counts', label: 'Marked', render: (row) => `${row.records?.length || 0} student(s)` },
    { key: 'isLocked', label: 'Lock State', render: (row) => <StatusBadge status={row.isLocked ? 'locked' : 'active'} label={row.isLocked ? 'Locked' : 'Unlocked'} /> },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="row-actions">
          {canMark && !row.isLocked && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>
          )}
          {canLock && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleLockToggle(row)}>
              {row.isLocked ? <Unlock size={13} /> : <Lock size={13} />}
              <span>{row.isLocked ? 'Unlock' : 'Lock'}</span>
            </button>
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
          <h1>Student Attendance</h1>
        </div>
        {canMark && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={16} />
            <span>Mark attendance</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      {!isStudentOrParent && (
        <div className="tab-bar">
          <button type="button" className={`tab-button ${tab === 'sessions' ? 'active' : ''}`} onClick={() => setTab('sessions')}>
            Attendance Sessions
          </button>
          <button type="button" className={`tab-button ${tab === 'summary' ? 'active' : ''}`} onClick={() => setTab('summary')}>
            Percentage &amp; Shortage Summary
          </button>
        </div>
      )}

      {tab === 'sessions' && !isStudentOrParent && (
        <div className="card-panel">
          <FilterBar
            filters={[
              {
                key: 'section',
                label: 'Sections',
                value: sessions.filters.section,
                onChange: (val) => sessions.updateFilter('section', val),
                options: sections.map((s) => ({ value: s._id, label: `Sem ${s.semester} - Sec ${s.name}` }))
              },
              {
                key: 'subject',
                label: 'Subjects',
                value: sessions.filters.subject,
                onChange: (val) => sessions.updateFilter('subject', val),
                options: subjects.map((s) => ({ value: s._id, label: `${s.code} - ${s.name}` }))
              },
              {
                key: 'isLocked',
                label: 'Lock Status',
                value: sessions.filters.isLocked,
                onChange: (val) => sessions.updateFilter('isLocked', val),
                options: [
                  { value: 'false', label: 'Unlocked' },
                  { value: 'true', label: 'Locked' }
                ]
              }
            ]}
            onReset={sessions.resetFilters}
          />
          <DataTable columns={sessionColumns} rows={sessions.items} loading={sessions.loading} error={sessions.error} onRetry={sessions.reload} />
          <Pagination meta={sessions.meta} onPageChange={sessions.setPage} />
        </div>
      )}

      {tab === 'summary' && (
        <div className="card-panel">
          {summaryLoading && <div className="panel-state"><span className="spinner" /><span>Loading attendance summary...</span></div>}
          {summaryError && <div className="panel-state"><p className="panel-state-error" style={{ margin: 0 }}>{summaryError}</p><button type="button" className="btn btn-secondary btn-sm" onClick={loadSummary}>Try again</button></div>}
          {!summaryLoading && !summaryError && summaryData.length === 0 && (
            <div className="panel-state"><strong>No attendance records found yet.</strong></div>
          )}
          {!summaryLoading && !summaryError && summaryData.length > 0 && (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student / Subject</th>
                    <th>Present</th>
                    <th>Late</th>
                    <th>Absent</th>
                    <th>Excused (Excluded)</th>
                    <th>Attendance %</th>
                    <th>Threshold (75%)</th>
                  </tr>
                </thead>
                <tbody>
                  {summaryData.map((entry) => (
                    <tr key={entry.student}>
                      <td>
                        <strong>
                          {entry.studentInfo?.name
                            ? `${entry.studentInfo.name}${entry.studentInfo.rollNumber ? ` (${entry.studentInfo.rollNumber})` : ''}`
                            : (entry.studentInfo?.rollNumber || `Student ${entry.student}`)}
                        </strong>
                        <span className="subtext">
                          {(entry.subjects || []).map((s) => `${s.subject?.code || ''}: ${s.displayAttendancePercentage ?? '—'}%`).join(' • ')}
                        </span>
                      </td>
                      <td>{entry.overall.present}</td>
                      <td>{entry.overall.late}</td>
                      <td>{entry.overall.absent}</td>
                      <td>{entry.overall.excused}</td>
                      <td>
                        <strong>
                          {entry.overall.displayAttendancePercentage !== null
                            ? `${entry.overall.displayAttendancePercentage}%`
                            : 'N/A'}
                        </strong>
                      </td>
                      <td>
                        <StatusBadge
                          status={entry.overall.hasShortage ? 'shortage' : 'active'}
                          label={entry.overall.hasShortage ? 'Shortage (<75%)' : 'OK'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ModalForm
        open={modalOpen}
        title={editingSession ? 'Edit attendance session' : 'Mark attendance'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid" style={{ marginBottom: 16 }}>
          <div className="form-field">
            <label htmlFor="att-date">Date</label>
            <input id="att-date" type="date" required disabled={Boolean(editingSession)} value={formMeta.date} onChange={(e) => setFormMeta({ ...formMeta, date: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="att-period">Period (1–12)</label>
            <input id="att-period" type="number" min={1} max={12} required disabled={Boolean(editingSession)} value={formMeta.periodNumber} onChange={(e) => setFormMeta({ ...formMeta, periodNumber: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="att-sec">Section</label>
            <select
              id="att-sec"
              required
              disabled={Boolean(editingSession)}
              value={formMeta.section}
              onChange={(e) => {
                setFormMeta({ ...formMeta, section: e.target.value });
                loadSectionRoster(e.target.value);
              }}
            >
              <option value="">Select section</option>
              {sections.map((s) => <option key={s._id} value={s._id}>{s.course?.code} • Sem {s.semester} • Sec {s.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="att-sub">Subject</label>
            <select id="att-sub" required disabled={Boolean(editingSession)} value={formMeta.subject} onChange={(e) => setFormMeta({ ...formMeta, subject: e.target.value })}>
              <option value="">Select subject</option>
              {subjects.map((sub) => <option key={sub._id} value={sub._id}>{sub.code} — {sub.name}</option>)}
            </select>
          </div>
        </div>

        {loadingRoster && <p className="subtext">Loading enrolled students...</p>}
        {!loadingRoster && records.length === 0 && <p className="subtext">No active students found in this section.</p>}
        {!loadingRoster && records.length > 0 && (
          <div className="table-scroll" style={{ maxHeight: 260, border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {records.map((rec, index) => (
                  <tr key={rec.student}>
                    <td><strong>{rec.rollNumber}</strong><span className="subtext">{rec.name}</span></td>
                    <td>
                      <select
                        className="filter-select"
                        aria-label={`Status for ${rec.rollNumber}`}
                        value={rec.status}
                        onChange={(e) => {
                          const next = [...records];
                          next[index] = { ...next[index], status: e.target.value };
                          setRecords(next);
                        }}
                      >
                        {ATT_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                    </td>
                    <td>
                      <input
                        className="filter-select"
                        placeholder="Optional"
                        value={rec.remarks}
                        onChange={(e) => {
                          const next = [...records];
                          next[index] = { ...next[index], remarks: e.target.value };
                          setRecords(next);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModalForm>
    </section>
  );
}
