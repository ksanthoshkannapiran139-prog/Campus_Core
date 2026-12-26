import { useCallback, useEffect, useState } from 'react';
import { Activity, Building2, GraduationCap, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getDashboardSummary } from '../services/dashboardService.js';
import { getApiErrorMessage } from '../hooks/useResourceList.js';
import { AnnouncementPanel } from '../components/common/AnnouncementPanel.jsx';
import { MetricCard } from '../components/common/MetricCard.jsx';
import { PageHeader } from '../components/common/PageHeader.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { SuperAdminAnalytics } from '../components/analytics/SuperAdminAnalytics.jsx';

const roleTitles = {
  super_admin: 'Super Administrator overview',
  admin: 'College administration overview',
  hod: 'Department overview',
  staff: 'Faculty workspace',
  student: 'Student dashboard',
  parent: 'Parent portal'
};

const roleCards = {
  super_admin: ['College administration', 'User management', 'System overview', 'Audit logs'],
  admin: ['College operations', 'Departments', 'Users', 'Recent activity'],
  hod: ['Department students', 'Faculty', 'Department attendance', 'Subject performance'],
  staff: ['Assigned classes', 'Attendance entry', 'Timetable', 'Student information'],
  student: ['Attendance', 'Timetable', 'Examination results', 'Fees'],
  parent: ['Linked students', 'Attendance', 'Results', 'Fee status']
};

const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format(Number(amount || 0));

function FeeSummaryPanel({ feeSummary, title = 'Outstanding Fee Summary' }) {
  if (!feeSummary) return null;
  return (
    <article className="profile-card">
      <h2>{title}</h2>
      <div className="summary-strip">
        <div className="metric-box">
          <span>Active Invoices</span>
          <strong>{feeSummary.totalInvoices ?? 0}</strong>
        </div>
        <div className="metric-box">
          <span>Outstanding Dues</span>
          <strong>{formatCurrency(feeSummary.totalOutstandingDues)}</strong>
        </div>
        <div className="metric-box">
          <span>Overdue Invoices</span>
          <strong>{feeSummary.overdueCount ?? 0}</strong>
        </div>
        <div className="metric-box">
          <span>Overdue Dues</span>
          <strong>{formatCurrency(feeSummary.totalOverdueDues)}</strong>
        </div>
      </div>
    </article>
  );
}

function RecentNotificationsPanel({ notifications = [] }) {
  return (
    <AnnouncementPanel
      title="Recent Notifications"
      notifications={notifications}
      emptyText="No recent notifications."
    />
  );
}

function AuditActivityPanel({ title, entries = [], emptyText = 'No activity recorded yet.' }) {
  return (
    <article className="profile-card">
      <h2>{title}</h2>
      {entries.length === 0 ? (
        <p className="subtext">{emptyText}</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Action</th>
                <th>Summary</th>
                <th>Outcome</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry._id}>
                  <td><strong>{entry.action}</strong><span className="subtext">{entry.actorRole}</span></td>
                  <td>{entry.summary}</td>
                  <td><StatusBadge status={entry.status} /></td>
                  <td>{new Date(entry.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const role = user?.role;
  const title = roleTitles[role] || 'Campus overview';
  const fallbackCards = (roleCards[role] || []).map((label) => ({ label, value: '—' }));

  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(async () => {
    if (!role) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await getDashboardSummary();
      setSummary(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load dashboard metrics.'));
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const metrics = Array.isArray(summary?.metrics) && summary.metrics.length > 0 ? summary.metrics : null;
  const details = summary?.details || null;
  const cards = metrics || fallbackCards;

  return (
    <section className="dashboard-content">
      <PageHeader
        eyebrow="CampusCore workspace"
        title={title}
        breadcrumbs={[{ label: 'CampusCore' }, { label: 'Dashboard' }]}
      />

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadSummary}>Retry</button>
        </div>
      )}

      <div className="summary-grid" aria-label="Workspace summary">
        {cards.slice(0, 4).map((card, index) => {
          const Icon = [Building2, Users, GraduationCap, Activity][index % 4];
          return (
            <MetricCard
              key={card.label}
              icon={Icon}
              label={card.label}
              value={card.value}
              loading={loading && !metrics}
            />
          );
        })}
      </div>

      {loading && !summary && (
        <div className="card-panel" style={{ marginTop: 18 }}>
          <div className="panel-state">
            <span className="spinner" />
            <span>Loading role overview...</span>
          </div>
        </div>
      )}

      {role === 'super_admin' && <SuperAdminAnalytics />}

      {role === 'super_admin' && details && (
        <div className="profile-grid" style={{ marginTop: 18 }}>
          <AuditActivityPanel title="Recent Administrative Activity" entries={details.recentAdminActivity} />
          <AuditActivityPanel title="Recent System Audit Activity" entries={details.recentSystemAudit} />
        </div>
      )}

      {role === 'admin' && details && (
        <div className="profile-grid" style={{ marginTop: 18 }}>
          <article className="profile-card">
            <h2>Institution &amp; Academic Structure</h2>
            <dl className="detail-list">
              <div className="detail-row"><dt>Active Students / Staff / Parents</dt><dd>{details.peopleCounts?.students ?? 0} / {details.peopleCounts?.staff ?? 0} / {details.peopleCounts?.parents ?? 0}</dd></div>
              <div className="detail-row"><dt>Departments / Courses</dt><dd>{details.academicStructure?.departments ?? 0} / {details.academicStructure?.courses ?? 0}</dd></div>
              <div className="detail-row"><dt>Batches / Sections / Subjects</dt><dd>{details.academicStructure?.batches ?? 0} / {details.academicStructure?.sections ?? 0} / {details.academicStructure?.subjects ?? 0}</dd></div>
              <div className="detail-row"><dt>Pending Parent Verifications</dt><dd><StatusBadge status={details.operationalAlerts?.pendingParentVerifications > 0 ? 'pending' : 'verified'} label={`${details.operationalAlerts?.pendingParentVerifications ?? 0} pending`} /></dd></div>
            </dl>
          </article>
          <FeeSummaryPanel feeSummary={details.feeSummary} />
          <AuditActivityPanel title="Recent User Management Activity" entries={details.recentUserActivity} />
          <RecentNotificationsPanel notifications={details.recentNotifications} />
        </div>
      )}

      {role === 'hod' && details && (
        <div className="profile-grid" style={{ marginTop: 18 }}>
          {details.unlinked ? (
            <article className="profile-card" style={{ gridColumn: '1 / -1' }}>
              <h2>Department Profile Not Linked</h2>
              <p className="subtext">This HOD account is not yet linked to an assigned department staff record.</p>
            </article>
          ) : (
            <>
              <article className="profile-card">
                <h2>Department Overview ({details.department?.code || 'Department'})</h2>
                <dl className="detail-list">
                  <div className="detail-row"><dt>Department</dt><dd>{details.department?.name || '—'}</dd></div>
                  <div className="detail-row"><dt>Active Subjects / Sections</dt><dd>{details.academicOverview?.subjects ?? 0} / {details.academicOverview?.sections ?? 0}</dd></div>
                  <div className="detail-row"><dt>Department Attendance</dt><dd><strong>{details.attendanceOverview?.displayPercentage || '—'}</strong> ({details.attendanceOverview?.attendedSessions ?? 0}/{details.attendanceOverview?.countedSessions ?? 0})</dd></div>
                  <div className="detail-row"><dt>Exams (Total / Published)</dt><dd>{details.examinationOverview?.totalExams ?? 0} / {details.examinationOverview?.publishedExams ?? 0}</dd></div>
                </dl>
              </article>
              <article className="profile-card">
                <h2>Department Published Results</h2>
                <div className="summary-strip">
                  <div className="metric-box"><span>Published</span><strong>{details.resultSummary?.totalPublished ?? 0}</strong></div>
                  <div className="metric-box"><span>Pass</span><strong>{details.resultSummary?.pass ?? 0}</strong></div>
                  <div className="metric-box"><span>Fail</span><strong>{details.resultSummary?.fail ?? 0}</strong></div>
                  <div className="metric-box"><span>Incomplete</span><strong>{details.resultSummary?.incomplete ?? 0}</strong></div>
                </div>
              </article>
            </>
          )}
        </div>
      )}

      {role === 'staff' && details && (
        <div className="profile-grid" style={{ marginTop: 18 }}>
          <article className="profile-card">
            <h2>Assigned Subjects &amp; Authorized Sections</h2>
            <p className="subtext" style={{ marginBottom: 10 }}>
              Students in authorized sections: <strong>{details.studentCount ?? 0}</strong>
            </p>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>Subjects ({details.assignedSubjects?.length ?? 0})</dt>
                <dd>{details.assignedSubjects?.length ? details.assignedSubjects.map((s) => `${s.code} (${s.name})`).join(', ') : 'None assigned'}</dd>
              </div>
              <div className="detail-row">
                <dt>Authorized Sections ({details.authorizedSections?.length ?? 0})</dt>
                <dd>{details.authorizedSections?.length ? details.authorizedSections.map((sec) => `${sec.courseCode} Sem ${sec.semester}-${sec.name}${sec.isAdvisor ? ' [Advisor]' : ''}`).join(', ') : 'None assigned'}</dd>
              </div>
            </dl>
          </article>
          <article className="profile-card">
            <h2>Pending Marks &amp; Exam Workload</h2>
            {details.marksWorkload?.pendingExams?.length > 0 ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Exam</th>
                      <th>Type</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.marksWorkload.pendingExams.map((ex) => (
                      <tr key={ex._id}>
                        <td><strong>{ex.code}</strong><span className="subtext">{ex.name}</span></td>
                        <td style={{ textTransform: 'capitalize' }}>{ex.examType}</td>
                        <td><StatusBadge status={ex.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="subtext">No pending unpublished examinations for your assigned subjects.</p>
            )}
          </article>
          <div style={{ gridColumn: '1 / -1' }}>
            <RecentNotificationsPanel notifications={details.recentNotifications} />
          </div>
        </div>
      )}

      {role === 'student' && details && (
        <div className="profile-grid" style={{ marginTop: 18 }}>
          <article className="profile-card">
            <h2>Subject Attendance &amp; Schedule</h2>
            {details.subjectAttendance?.length > 0 ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Attended</th>
                      <th>Percentage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.subjectAttendance.map((sub) => (
                      <tr key={sub.subject?.id || sub.subject?.code}>
                        <td><strong>{sub.subject?.code}</strong><span className="subtext">{sub.subject?.name}</span></td>
                        <td>{sub.attendedSessions}/{sub.countedSessions}</td>
                        <td><StatusBadge status={sub.hasShortage ? 'shortage' : 'pass'} label={sub.displayAttendancePercentage !== null ? `${sub.displayAttendancePercentage}%` : '—'} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="subtext">No attendance sessions recorded yet.</p>
            )}
          </article>
          <article className="profile-card">
            <h2>Published Results &amp; SGPA</h2>
            {details.publishedResults?.length > 0 ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Examination</th>
                      <th>SGPA</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.publishedResults.map((res) => (
                      <tr key={res._id}>
                        <td><strong>{res.examinationCode}</strong><span className="subtext">{res.examinationName}</span></td>
                        <td><strong>{res.sgpa !== null && res.sgpa !== undefined ? Number(res.sgpa).toFixed(2) : '—'}</strong></td>
                        <td><StatusBadge status={res.overallStatus} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="subtext">No published examination results available yet.</p>
            )}
          </article>
          <article className="profile-card">
            <h2>Upcoming Examinations</h2>
            {details.upcomingExaminations?.length > 0 ? (
              <dl className="detail-list">
                {details.upcomingExaminations.map((ex) => (
                  <div className="detail-row" key={ex._id}>
                    <dt><strong>{ex.code}</strong> — {ex.name}</dt>
                    <dd>{new Date(ex.startDate).toLocaleDateString()} (<StatusBadge status={ex.status} />)</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="subtext">No upcoming examinations scheduled.</p>
            )}
          </article>
          <FeeSummaryPanel feeSummary={details.feeSummary} title="My Fee Dues" />
          <div style={{ gridColumn: '1 / -1' }}>
            <RecentNotificationsPanel notifications={details.recentNotifications} />
          </div>
        </div>
      )}

      {role === 'parent' && details && (
        <div className="profile-grid" style={{ marginTop: 18 }}>
          {details.children?.length === 0 ? (
            <article className="profile-card" style={{ gridColumn: '1 / -1' }}>
              <h2>No Verified Linked Students</h2>
              <p className="subtext">Only institution-verified parent-student links display student attendance, examinations, results, and fee dues.</p>
            </article>
          ) : (
            (details.children || []).map((child) => (
              <article className="profile-card" key={child.studentId}>
                <h2>{child.name} ({child.rollNumber})</h2>
                <p className="subtext" style={{ marginBottom: 10 }}>
                  {child.departmentCode} • {child.courseCode} • Sec {child.sectionName} (Sem {child.currentSemester})
                </p>
                <dl className="detail-list">
                  <div className="detail-row">
                    <dt>Attendance</dt>
                    <dd>
                      <StatusBadge
                        status={child.attendance?.hasShortage ? 'shortage' : 'pass'}
                        label={
                          child.attendance?.displayAttendancePercentage !== null &&
                          child.attendance?.displayAttendancePercentage !== undefined
                            ? `${child.attendance.displayAttendancePercentage}%`
                            : '—'
                        }
                      />
                    </dd>
                  </div>
                  <div className="detail-row">
                    <dt>Published Results</dt>
                    <dd>
                      {child.publishedResults?.length > 0
                        ? child.publishedResults.map((r) => `${r.examinationCode}: SGPA ${r.sgpa ?? '—'} (${r.overallStatus})`).join(' • ')
                        : 'None published'}
                    </dd>
                  </div>
                  <div className="detail-row">
                    <dt>Upcoming Examinations</dt>
                    <dd>
                      {child.upcomingExaminations?.length > 0
                        ? child.upcomingExaminations.map((ex) => `${ex.code} (${new Date(ex.startDate).toLocaleDateString()})`).join(', ')
                        : 'None scheduled'}
                    </dd>
                  </div>
                  <div className="detail-row">
                    <dt>Fee Dues</dt>
                    <dd>
                      <strong>{formatCurrency(child.feeDues?.totalOutstandingDues)}</strong>
                      {child.feeDues?.overdueCount > 0 ? ` (${child.feeDues.overdueCount} overdue)` : ''}
                    </dd>
                  </div>
                </dl>
              </article>
            ))
          )}
          <FeeSummaryPanel feeSummary={details.feeSummary} title="Combined Family Fee Dues" />
          <RecentNotificationsPanel notifications={details.recentNotifications} />
        </div>
      )}
    </section>
  );
}
