import { useEffect, useState } from 'react';
import { CheckCircle2, Eye } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canPublishResults } from '../../routes/navigation.js';
import { examinationsApi, resultsApi } from '../../services/academicService.js';
import { sectionsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { ConfirmDialog } from '../../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

export function ResultsPage() {
  const { user } = useAuth();
  const isStudentOrParent = user?.role === 'student' || user?.role === 'parent';
  const canPublish = canPublishResults(user?.role);

  const fetchFn = isStudentOrParent ? resultsApi.getMe : resultsApi.list;
  const list = useResourceList(fetchFn, { examination: '', section: '', isPublished: '' });

  const [exams, setExams] = useState([]);
  const [sections, setSections] = useState([]);
  const [detailRow, setDetailRow] = useState(null);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    examinationsApi.list({ limit: 100 }).then((r) => setExams(r.items || [])).catch(() => {});
    if (!isStudentOrParent) {
      sectionsApi.list({ limit: 100 }).then((r) => setSections(r.items || [])).catch(() => {});
    }
  }, [isStudentOrParent]);

  function handlePublishExam() {
    if (!list.filters.examination) {
      setActionError('Select an examination filter first before publishing.');
      return;
    }
    setConfirmPublishOpen(true);
  }

  async function executePublishExam() {
    if (!list.filters.examination) return;
    setConfirmPublishOpen(false);
    setPublishing(true);
    setActionError('');
    setNotice('');
    try {
      const outcome = await resultsApi.publishExam(list.filters.examination);
      setNotice(`Published results for ${outcome.publishedCount} student(s).`);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to publish examination results.'));
    } finally {
      setPublishing(false);
    }
  }

  const columns = [
    { key: 'student', label: 'Student', render: (row) => <div><strong>{row.student?.rollNumber || '—'}</strong><span className="subtext">{row.student?.user?.name || ''}</span></div> },
    { key: 'exam', label: 'Examination', render: (row) => <div><strong>{row.examination?.code || '—'}</strong><span className="subtext">{row.examination?.name || ''}</span></div> },
    { key: 'totals', label: 'Total / %', render: (row) => row.display?.totalObtained ? `${row.display.totalObtained} / ${row.totalMaxMarks} (${row.display.aggregatePercentage}%)` : 'Incomplete' },
    { key: 'sgpa', label: 'SGPA / Grade', render: (row) => row.display?.sgpa ? `${row.display.sgpa} (${row.overallGrade})` : '—' },
    { key: 'overallStatus', label: 'Result', render: (row) => <StatusBadge status={row.overallStatus} /> },
    { key: 'isPublished', label: 'Visibility', render: (row) => <StatusBadge status={row.isPublished ? 'published' : 'pending'} label={row.isPublished ? 'Published' : 'Unpublished'} /> },
    {
      key: 'actions',
      label: 'Details',
      render: (row) => (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDetailRow(row)}>
          <Eye size={13} />
          <span>Breakdown</span>
        </button>
      )
    }
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Academic Management</p>
          <h1>Compiled Results &amp; SGPA</h1>
        </div>
        {canPublish && (
          <button type="button" className="btn btn-primary" disabled={publishing || !list.filters.examination} onClick={handlePublishExam}>
            <CheckCircle2 size={16} />
            <span>{publishing ? 'Publishing...' : 'Publish Exam Results'}</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          filters={[
            {
              key: 'examination',
              label: 'Examinations',
              value: list.filters.examination,
              onChange: (val) => list.updateFilter('examination', val),
              options: exams.map((ex) => ({ value: ex._id, label: `${ex.code} — ${ex.name}` }))
            },
            ...(!isStudentOrParent
              ? [
                  {
                    key: 'section',
                    label: 'Sections',
                    value: list.filters.section,
                    onChange: (val) => list.updateFilter('section', val),
                    options: sections.map((s) => ({ value: s._id, label: `Sem ${s.semester} - Sec ${s.name}` }))
                  },
                  {
                    key: 'isPublished',
                    label: 'Publish State',
                    value: list.filters.isPublished,
                    onChange: (val) => list.updateFilter('isPublished', val),
                    options: [
                      { value: 'true', label: 'Published' },
                      { value: 'false', label: 'Unpublished' }
                    ]
                  }
                ]
              : [])
          ]}
          onReset={list.resetFilters}
        />

        <DataTable
          columns={columns}
          rows={list.items}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          emptyMessage={isStudentOrParent ? 'No published results are available yet.' : 'No result records match the selected filters.'}
        />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={Boolean(detailRow)}
        title={`Result Breakdown: ${detailRow?.student?.rollNumber || ''}`}
        onClose={() => setDetailRow(null)}
        onSubmit={(e) => { e.preventDefault(); setDetailRow(null); }}
        hideFooter
      >
        {detailRow && (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="summary-strip" style={{ marginBottom: 0 }}>
              <div className="metric-box"><span>Total</span><strong>{detailRow.display?.totalObtained ?? '—'}</strong></div>
              <div className="metric-box"><span>SGPA (Proposed)</span><strong>{detailRow.display?.sgpa ?? '—'}</strong></div>
              <div className="metric-box"><span>Grade</span><strong>{detailRow.overallGrade ?? '—'}</strong></div>
              <div className="metric-box"><span>Status</span><div style={{ marginTop: 4 }}><StatusBadge status={detailRow.overallStatus} /></div></div>
            </div>

            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Assessments (30/75 each)</th>
                    <th>Int (25)</th>
                    <th>Ext (75)</th>
                    <th>Total (100)</th>
                    <th>Grade</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailRow.subjectResults || []).map((sr, idx) => {
                    const a = sr.assessments || {};
                    const summaryText = sr.paperCategory === 'practical'
                      ? `Model: ${a.modelPractical?.isAbsent ? 'AB' : (a.modelPractical?.marks ?? '—')} (${a.modelPractical?.assessmentStatus}), Main: ${a.mainPractical?.isAbsent ? 'AB' : (a.mainPractical?.marks ?? '—')} (${a.mainPractical?.assessmentStatus})`
                      : `CIA1: ${a.cia1?.isAbsent ? 'AB' : (a.cia1?.marks ?? '—')} (${a.cia1?.assessmentStatus}), CIA2: ${a.cia2?.isAbsent ? 'AB' : (a.cia2?.marks ?? '—')} (${a.cia2?.assessmentStatus}), End: ${a.endSemester?.isAbsent ? 'AB' : (a.endSemester?.marks ?? '—')} (${a.endSemester?.assessmentStatus})`;
                    return (
                      <tr key={idx}>
                        <td><strong>{sr.subject?.code || 'Subject'}</strong><span className="subtext">{sr.paperCategory}</span></td>
                        <td style={{ fontSize: 12 }}>{summaryText}</td>
                        <td>{sr.display?.internalMarks ?? '—'}</td>
                        <td>{sr.display?.externalMarks ?? '—'}</td>
                        <td><strong>{sr.display?.totalMarks ?? '—'}</strong></td>
                        <td>{sr.grade ?? '—'}</td>
                        <td><StatusBadge status={sr.subjectStatus} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {!isStudentOrParent && (detailRow.subjectResults || []).some((sr) => sr.auditHistory?.length > 0) && (
              <div>
                <strong style={{ fontSize: 13 }}>Marks Audit History</strong>
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--text-secondary)', display: 'grid', gap: 4 }}>
                  {(detailRow.subjectResults || []).flatMap((sr) =>
                    (sr.auditHistory || []).map((h, i) => (
                      <li key={`${sr.subject?.code}-${i}`}>
                        [{sr.subject?.code}] {h.assessmentType} {h.action} ({h.source}): {h.previousMarks ?? 'none'} → {h.newAbsent ? 'AB' : h.newMarks}
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )}
          </div>
        )}
      </ModalForm>

      <ConfirmDialog
        open={confirmPublishOpen}
        title="Publish Examination Results"
        message="Publish all results for the selected examination? Published results become visible to students and verified parents."
        confirmLabel="Publish Results"
        tone="primary"
        submitting={publishing}
        onConfirm={executePublishExam}
        onCancel={() => setConfirmPublishOpen(false)}
      />
    </section>
  );
}
