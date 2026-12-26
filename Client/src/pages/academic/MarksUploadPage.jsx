import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Save, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canEditMarks } from '../../routes/navigation.js';
import { examinationsApi, resultsApi } from '../../services/academicService.js';
import { sectionsApi, studentsApi, triggerCsvDownload } from '../../services/coreService.js';
import { getApiErrorMessage } from '../../hooks/useResourceList.js';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';

export function MarksUploadPage() {
  const { user } = useAuth();
  const canEdit = canEditMarks(user?.role);

  const [mode, setMode] = useState('excel');
  const [exams, setExams] = useState([]);
  const [sections, setSections] = useState([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [assessmentType, setAssessmentType] = useState('');

  const [excelFile, setExcelFile] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [importResult, setImportResult] = useState(null);

  const [roster, setRoster] = useState([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [manualOverwrite, setManualOverwrite] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    examinationsApi.list({ limit: 100 }).then((r) => {
      const editableExams = (r.items || []).filter((ex) => ex.status !== 'published');
      setExams(editableExams);
      if (editableExams[0]) {
        setSelectedExamId(editableExams[0]._id);
        const firstSched = editableExams[0].schedules?.[0];
        if (firstSched) {
          setSelectedSubjectId(firstSched.subject?._id || firstSched.subject || '');
          setAssessmentType(firstSched.allowedAssessments?.[0] || 'cia1');
        }
      }
    }).catch(() => {});
    sectionsApi.list({ limit: 100 }).then((r) => setSections(r.items || [])).catch(() => {});
  }, []);

  const selectedExam = exams.find((e) => e._id === selectedExamId) || null;
  const schedules = selectedExam?.schedules || [];
  const selectedSchedule = schedules.find(
    (s) => (s.subject?._id || s.subject) === selectedSubjectId
  ) || null;
  const allowedAssessments = selectedSchedule?.allowedAssessments || [];
  const filteredSections = selectedExam
    ? sections.filter((sec) => (sec.batch?._id || sec.batch) === (selectedExam.batch?._id || selectedExam.batch))
    : sections;

  useEffect(() => {
    if (!selectedExam || mode !== 'manual' || !selectedSubjectId || !assessmentType) return;
    const batchId = selectedExam.batch?._id || selectedExam.batch;
    if (!batchId) return;
    let active = true;
    setLoadingRoster(true);
    Promise.all([
      studentsApi.list({ batch: batchId, section: selectedSectionId || undefined, academicStatus: 'active', limit: 100 }),
      resultsApi
        .list({ examination: selectedExam._id, section: selectedSectionId || undefined, limit: 100 })
        .catch(() => ({ items: [] }))
    ])
      .then(([stuRes, resData]) => {
        if (!active) return;
        const existingByStudent = new Map();
        for (const doc of resData.items || []) {
          const sid = doc.student?._id || doc.student;
          if (!sid) continue;
          const subRes = (doc.subjectResults || []).find(
            (sr) => (sr.subject?._id || sr.subject) === selectedSubjectId
          );
          const entry = subRes?.assessments?.[assessmentType];
          if (entry && (entry.isAbsent || (entry.marks !== null && entry.marks !== undefined))) {
            existingByStudent.set(sid, entry);
          }
        }
        setRoster((stuRes.items || []).map((stu) => {
          const existing = existingByStudent.get(stu._id);
          return {
            student: stu._id,
            rollNumber: stu.rollNumber,
            name: stu.user?.name || '',
            marks: existing && existing.marks !== null && existing.marks !== undefined ? String(existing.marks) : '',
            isAbsent: Boolean(existing?.isAbsent)
          };
        }));
      })
      .catch(() => {
        if (active) setRoster([]);
      })
      .finally(() => {
        if (active) setLoadingRoster(false);
      });
    return () => {
      active = false;
    };
  }, [selectedExam, selectedSubjectId, selectedSectionId, assessmentType, mode]);

  function handleExamChange(examId) {
    setSelectedExamId(examId);
    setSelectedSectionId('');
    setPreviewData(null);
    setImportResult(null);
    const exam = exams.find((e) => e._id === examId);
    const firstSched = exam?.schedules?.[0];
    setSelectedSubjectId(firstSched ? (firstSched.subject?._id || firstSched.subject) : '');
    setAssessmentType(firstSched?.allowedAssessments?.[0] || '');
  }

  function handleSubjectChange(subjectId) {
    setSelectedSubjectId(subjectId);
    setPreviewData(null);
    setImportResult(null);
    const sched = schedules.find((s) => (s.subject?._id || s.subject) === subjectId);
    setAssessmentType(sched?.allowedAssessments?.[0] || '');
  }

  async function handleDownloadTemplate() {
    setError('');
    try {
      const blob = await resultsApi.downloadTemplate({
        examinationId: selectedExamId,
        subjectId: selectedSubjectId,
        sectionId: selectedSectionId || undefined,
        assessmentType
      });
      triggerCsvDownload(blob, `marks-template-${assessmentType}.xlsx`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to download Excel template.'));
    }
  }

  async function handlePreview(event) {
    event.preventDefault();
    if (!excelFile) {
      setError('Please select a .xlsx file first.');
      return;
    }
    setSubmitting(true);
    setError('');
    setNotice('');
    setImportResult(null);
    try {
      const preview = await resultsApi.previewExcelImport({
        file: excelFile,
        examinationId: selectedExamId,
        subjectId: selectedSubjectId,
        sectionId: selectedSectionId || undefined,
        assessmentType
      });
      setPreviewData(preview);
    } catch (err) {
      setPreviewData(null);
      setError(getApiErrorMessage(err, 'Unable to preview Excel import.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmImport() {
    if (!excelFile) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const summary = await resultsApi.confirmExcelImport({
        file: excelFile,
        examinationId: selectedExamId,
        subjectId: selectedSubjectId,
        sectionId: selectedSectionId || undefined,
        assessmentType,
        confirmOverwrite
      });
      setImportResult(summary);
      setNotice(`Processed ${summary.totalRows} row(s): ${summary.importedCount} imported, ${summary.failedCount} failed.`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Excel marks confirmation failed.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManualSubmit(event) {
    event.preventDefault();
    const entriesToSave = roster
      .filter((row) => row.isAbsent || row.marks !== '')
      .map((row) => ({
        student: row.student,
        marks: row.isAbsent ? 0 : Number(row.marks),
        isAbsent: row.isAbsent
      }));

    if (entriesToSave.length === 0) {
      setError('Enter marks or mark absent for at least one student.');
      return;
    }

    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const outcome = await resultsApi.enterMarks({
        examination: selectedExamId,
        subject: selectedSubjectId,
        section: selectedSectionId || undefined,
        assessmentType,
        confirmOverwrite: manualOverwrite,
        entries: entriesToSave
      });
      setNotice(`Saved ${outcome.updatedCount} student mark(s).${outcome.conflictCount ? ` ${outcome.conflictCount} conflict(s) skipped.` : ''}`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to save manual marks.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Academic Management</p>
          <h1>Marks Entry &amp; Excel Upload</h1>
        </div>
        {canEdit && selectedExamId && selectedSubjectId && assessmentType && (
          <button type="button" className="btn btn-secondary" onClick={handleDownloadTemplate}>
            <Download size={16} />
            <span>Download .xlsx Template</span>
          </button>
        )}
      </div>

      {!canEdit && (
        <div className="alert-banner alert-success" role="status">
          Read-only view: marks entry and Excel uploads are restricted to authorized faculty, HOD, and administrators. View compiled marks in Results &amp; SGPA.
        </div>
      )}

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {error && <div className="alert-banner alert-error" role="alert">{error}</div>}

      {canEdit && (
        <>
          <div className="card-panel" style={{ padding: 20, marginBottom: 16 }}>
            <div className="form-grid">
              <div className="form-field">
                <label htmlFor="mk-exam">Examination (unpublished only)</label>
                <select id="mk-exam" value={selectedExamId} onChange={(e) => handleExamChange(e.target.value)}>
                  <option value="">{exams.length === 0 ? 'No editable examinations available' : 'Select examination'}</option>
                  {exams.map((ex) => (
                    <option key={ex._id} value={ex._id}>{ex.code} — {ex.name} ({ex.status})</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="mk-sub">Subject</label>
                <select id="mk-sub" value={selectedSubjectId} onChange={(e) => handleSubjectChange(e.target.value)}>
                  <option value="">Select subject</option>
                  {schedules.map((s) => {
                    const sid = s.subject?._id || s.subject;
                    return (
                      <option key={sid} value={sid}>
                        {s.subject?.code || sid} — {s.subject?.name || ''} ({s.paperCategory})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="mk-assess">Assessment (Max: 75 • Pass: 30)</label>
                <select id="mk-assess" value={assessmentType} onChange={(e) => { setAssessmentType(e.target.value); setPreviewData(null); setImportResult(null); }}>
                  <option value="">Select assessment</option>
                  {allowedAssessments.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="mk-sec">Section (optional)</label>
                <select id="mk-sec" value={selectedSectionId} onChange={(e) => { setSelectedSectionId(e.target.value); setPreviewData(null); }}>
                  <option value="">All sections in batch</option>
                  {filteredSections.map((sec) => (
                    <option key={sec._id} value={sec._id}>{sec.course?.code} • {sec.batch?.name} • Sec {sec.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="tab-bar">
            <button type="button" className={`tab-button ${mode === 'excel' ? 'active' : ''}`} onClick={() => setMode('excel')}>
              Excel .xlsx Import (Preview &amp; Confirm)
            </button>
            <button type="button" className={`tab-button ${mode === 'manual' ? 'active' : ''}`} onClick={() => setMode('manual')}>
              Manual Marks Entry
            </button>
          </div>

          {mode === 'excel' && (
            <div className="card-panel" style={{ padding: 20 }}>
              <form onSubmit={handlePreview} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                <input
                  type="file"
                  aria-label="Upload Excel marks file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => {
                    setExcelFile(e.target.files?.[0] || null);
                    setPreviewData(null);
                    setImportResult(null);
                  }}
                />
                <button type="submit" className="btn btn-primary" disabled={submitting || !selectedExamId || !selectedSubjectId || !assessmentType}>
                  <FileSpreadsheet size={16} />
                  <span>{submitting ? 'Validating...' : 'Step 1: Preview Import'}</span>
                </button>
              </form>

              {previewData && (
                <div style={{ marginTop: 20 }}>
                  <div className="summary-strip">
                    <div className="metric-box"><span>Total Rows</span><strong>{previewData.totalRows}</strong></div>
                    <div className="metric-box"><span>Valid Rows</span><strong>{previewData.validCount}</strong></div>
                    <div className="metric-box"><span>Existing Conflicts</span><strong>{previewData.conflictCount}</strong></div>
                    <div className="metric-box"><span>Errors</span><strong>{previewData.errorCount}</strong></div>
                  </div>

                  {(previewData.validRows?.length > 0 || previewData.conflictRows?.length > 0) && (
                    <div className="table-scroll" style={{ border: '1px solid var(--border-subtle)', borderRadius: 8, marginBottom: 16 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Row</th>
                            <th>Roll No</th>
                            <th>Marks (/75)</th>
                            <th>30/75 Status</th>
                            <th>Preview Total (/100)</th>
                            <th>Conflict</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...(previewData.validRows || []), ...(previewData.conflictRows || [])].map((row) => (
                            <tr key={`${row.row}-${row.rollNumber}`}>
                              <td>{row.row}</td>
                              <td><strong>{row.rollNumber}</strong><span className="subtext">{row.studentName}</span></td>
                              <td>{row.isAbsent ? 'AB (0)' : row.marks}</td>
                              <td><StatusBadge status={row.assessmentStatus} /></td>
                              <td>{row.previewTotalMarks !== null ? Number(row.previewTotalMarks).toFixed(2) : 'Incomplete'}</td>
                              <td>
                                {row.existingMarks !== undefined
                                  ? <StatusBadge status="pending" label={`Overwrite ${row.existingMarks}`} />
                                  : <StatusBadge status="active" label="New" />}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {previewData.errorRows?.length > 0 && (
                    <div className="table-scroll" style={{ border: '1px solid var(--status-danger-border)', borderRadius: 8, marginBottom: 16 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Excel Row</th>
                            <th>Roll No</th>
                            <th>Validation Error</th>
                          </tr>
                        </thead>
                        <tbody>
                          {previewData.errorRows.map((errRow, idx) => (
                            <tr key={`${errRow.row}-${idx}`}>
                              <td>{errRow.row}</td>
                              <td>{errRow.rollNumber || '—'}</td>
                              <td style={{ color: 'var(--status-danger-text)' }}>{errRow.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', justifyContent: 'space-between' }}>
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={confirmOverwrite}
                        onChange={(e) => setConfirmOverwrite(e.target.checked)}
                      />
                      <span>Confirm overwrite of existing unpublished marks (audited)</span>
                    </label>

                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={submitting || (previewData.validCount === 0 && (!confirmOverwrite || previewData.conflictCount === 0))}
                      onClick={handleConfirmImport}
                    >
                      <Upload size={16} />
                      <span>Step 2: Confirm &amp; Save Marks</span>
                    </button>
                  </div>
                </div>
              )}

              {importResult?.errors?.length > 0 && (
                <div className="table-scroll" style={{ marginTop: 16, border: '1px solid var(--status-danger-border)', borderRadius: 8 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Excel Row</th>
                        <th>Roll No</th>
                        <th>Skipped / Error Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importResult.errors.map((errItem, idx) => (
                        <tr key={`${errItem.row}-${idx}`}>
                          <td>{errItem.row}</td>
                          <td>{errItem.rollNumber || '—'}</td>
                          <td style={{ color: 'var(--status-danger-text)' }}>{errItem.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {mode === 'manual' && (
            <form className="card-panel" onSubmit={handleManualSubmit}>
              <div className="filter-bar">
                <label className="checkbox-inline">
                  <input type="checkbox" checked={manualOverwrite} onChange={(e) => setManualOverwrite(e.target.checked)} />
                  <span>Allow overwrite of existing unpublished marks</span>
                </label>
                <button type="submit" className="btn btn-primary" disabled={submitting || roster.length === 0}>
                  <Save size={16} />
                  <span>{submitting ? 'Saving...' : 'Save Marks'}</span>
                </button>
              </div>

              {loadingRoster && <div className="panel-state"><span className="spinner" /><span>Loading students...</span></div>}
              {!loadingRoster && roster.length === 0 && <div className="panel-state"><strong>No active students found in the selected batch/section.</strong></div>}
              {!loadingRoster && roster.length > 0 && (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Roll Number</th>
                        <th>Student</th>
                        <th>Marks (0 – 75, decimals allowed)</th>
                        <th>Absent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roster.map((row, idx) => (
                        <tr key={row.student}>
                          <td><strong>{row.rollNumber}</strong></td>
                          <td>{row.name}</td>
                          <td>
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              max={75}
                              disabled={row.isAbsent}
                              className="filter-select"
                              aria-label={`Marks for ${row.rollNumber}`}
                              value={row.isAbsent ? '0' : row.marks}
                              onChange={(e) => {
                                const next = [...roster];
                                next[idx] = { ...next[idx], marks: e.target.value };
                                setRoster(next);
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Absent for ${row.rollNumber}`}
                              checked={row.isAbsent}
                              onChange={(e) => {
                                const next = [...roster];
                                next[idx] = { ...next[idx], isAbsent: e.target.checked };
                                setRoster(next);
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </form>
          )}
        </>
      )}
    </section>
  );
}
