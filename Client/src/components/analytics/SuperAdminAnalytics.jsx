import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PlusCircle, ShieldCheck, Users } from 'lucide-react';
import { getSuperAdminAnalytics } from '../../services/dashboardService.js';
import { getApiErrorMessage } from '../../hooks/useResourceList.js';
import { StatusBadge } from '../common/StatusBadge.jsx';

const RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' }
];

const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
  'var(--chart-7)'
];

function UserGrowthLineChart({ points = [] }) {
  const [hovered, setHovered] = useState(null);

  if (!points.length) {
    return <p className="subtext">No registration trend data in this date range.</p>;
  }

  const width = 460;
  const height = 180;
  const padX = 28;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const maxVal = Math.max(1, ...points.map((p) => p.cumulativeTotal));

  const coords = points.map((p, idx) => {
    const x = points.length === 1 ? padX + innerW / 2 : padX + (idx / (points.length - 1)) * innerW;
    const y = padY + innerH - (p.cumulativeTotal / maxVal) * innerH;
    return { ...p, x, y };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  return (
    <div className="analytics-chart-wrap">
      {hovered && (
        <div className="analytics-tooltip" role="status">
          <strong>{hovered.date}</strong>: +{hovered.count} new (Total: {hovered.cumulativeTotal})
        </div>
      )}
      <svg viewBox={`0 0 ${width} ${height}`} className="analytics-svg" role="img" aria-label="User growth line chart">
        <line x1={padX} y1={padY + innerH} x2={width - padX} y2={padY + innerH} className="analytics-svg-axis" strokeWidth="1" />
        <line x1={padX} y1={padY} x2={padX} y2={padY + innerH} className="analytics-svg-axis" strokeWidth="1" />
        <polyline fill="none" className="analytics-svg-line" strokeWidth="2.5" points={polylinePoints} />
        {coords.map((pt) => (
          <circle
            key={pt.date}
            cx={pt.x}
            cy={pt.y}
            r={hovered?.date === pt.date ? 5.5 : 4}
            className="analytics-svg-dot"
            strokeWidth="1.5"
            tabIndex={0}
            aria-label={`${pt.date}: ${pt.cumulativeTotal} cumulative users`}
            onMouseEnter={() => setHovered(pt)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(pt)}
          />
        ))}
      </svg>
      <div className="analytics-axis-labels">
        <span>{points[0].date}</span>
        <span>Max cumulative: {maxVal}</span>
        <span>{points[points.length - 1].date}</span>
      </div>
    </div>
  );
}

function RoleDistributionDonut({ items = [] }) {
  const [hovered, setHovered] = useState(null);
  const total = items.reduce((sum, item) => sum + Number(item.total || 0), 0);

  if (!items.length || total === 0) {
    return <p className="subtext">No role distribution data in this date range.</p>;
  }

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  return (
    <div className="analytics-donut-layout">
      <div className="analytics-donut-svg-wrap">
        <svg viewBox="0 0 150 150" className="analytics-donut-svg" role="img" aria-label="Role distribution donut chart">
          <circle cx="75" cy="75" r={radius} fill="none" className="analytics-donut-track" strokeWidth="20" />
          {items.map((item, idx) => {
            const val = Number(item.total || 0);
            const dash = (val / total) * circumference;
            const offset = -cumulative;
            cumulative += dash;
            const color = CHART_COLORS[idx % CHART_COLORS.length];
            return (
              <circle
                key={item.role}
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                stroke={color}
                strokeWidth="20"
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={offset}
                transform="rotate(-90 75 75)"
                onMouseEnter={() => setHovered({ ...item, pct: ((val / total) * 100).toFixed(1) })}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}
          <text x="75" y="72" textAnchor="middle" fontSize="18" fontWeight="700" className="analytics-svg-title">
            {total}
          </text>
          <text x="75" y="89" textAnchor="middle" fontSize="10" className="analytics-svg-subtitle">
            Users
          </text>
        </svg>
        {hovered && (
          <div className="analytics-tooltip" role="status">
            <strong style={{ textTransform: 'capitalize' }}>{String(hovered.role).replace(/_/g, ' ')}</strong>: {hovered.total} ({hovered.pct}%)
          </div>
        )}
      </div>
      <ul className="analytics-legend">
        {items.map((item, idx) => {
          const pct = ((Number(item.total || 0) / total) * 100).toFixed(1);
          const color = CHART_COLORS[idx % CHART_COLORS.length];
          return (
            <li key={item.role}>
              <span className="analytics-swatch" style={{ backgroundColor: color }} />
              <span style={{ textTransform: 'capitalize', flex: 1 }}>{String(item.role).replace(/_/g, ' ')}</span>
              <strong>{item.total} ({pct}%)</strong>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DepartmentStudentsBarChart({ departments = [] }) {
  const [hovered, setHovered] = useState(null);
  const activeDepartments = departments.filter((d) => Number(d.studentCount || 0) > 0);

  if (!activeDepartments.length) {
    return <p className="subtext">No active department student enrollments recorded in this range.</p>;
  }

  const maxCount = Math.max(1, ...activeDepartments.map((d) => Number(d.studentCount || 0)));

  return (
    <div className="analytics-bars">
      {hovered && (
        <div className="analytics-tooltip" role="status">
          <strong>{hovered.name}</strong> ({hovered.code}): {hovered.studentCount} active student(s)
        </div>
      )}
      {activeDepartments.map((dept, idx) => {
        const count = Number(dept.studentCount || 0);
        const pctWidth = Math.round((count / maxCount) * 100);
        return (
          <div
            className="analytics-bar-row"
            key={dept.departmentId || dept.code}
            onMouseEnter={() => setHovered(dept)}
            onMouseLeave={() => setHovered(null)}
          >
            <div className="analytics-bar-label">
              <strong>{dept.name || dept.code}</strong>
              <span className="subtext">{dept.code}</span>
            </div>
            <div className="analytics-bar-track">
              <div
                className="analytics-bar-fill"
                style={{
                  width: `${pctWidth}%`,
                  backgroundColor: CHART_COLORS[idx % CHART_COLORS.length]
                }}
              />
            </div>
            <strong className="analytics-bar-value">{count}</strong>
          </div>
        );
      })}
    </div>
  );
}

function ActiveVsInactiveChart({ stats }) {
  const active = Number(stats?.active || 0);
  const inactive = Number(stats?.inactive || 0);
  const total = Number(stats?.total || active + inactive);

  if (total === 0) {
    return <p className="subtext">No user account status data in this date range.</p>;
  }

  const activePct = ((active / total) * 100).toFixed(1);
  const inactivePct = ((inactive / total) * 100).toFixed(1);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="analytics-split-track" role="img" aria-label={`Active ${active} (${activePct}%), Inactive ${inactive} (${inactivePct}%)`}>
        <div style={{ width: `${activePct}%`, backgroundColor: 'var(--status-success-text)' }} title={`Active: ${active} (${activePct}%)`} />
        <div style={{ width: `${inactivePct}%`, backgroundColor: 'var(--status-danger-text)' }} title={`Inactive: ${inactive} (${inactivePct}%)`} />
      </div>
      <div className="summary-strip" style={{ marginBottom: 0 }}>
        <div className="metric-box">
          <span>Active Users</span>
          <strong style={{ color: 'var(--status-success-text)' }}>{active} ({activePct}%)</strong>
        </div>
        <div className="metric-box">
          <span>Inactive Users</span>
          <strong style={{ color: 'var(--status-danger-text)' }}>{inactive} ({inactivePct}%)</strong>
        </div>
      </div>
    </div>
  );
}

function AuditTrendsChart({ trends = [] }) {
  const [hovered, setHovered] = useState(null);

  if (!trends.length) {
    return <p className="subtext">No audit activity recorded in this date range.</p>;
  }

  const slice = trends.slice(-14);
  const width = 460;
  const height = 180;
  const padX = 32;
  const padTop = 18;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const maxTotal = Math.max(1, ...slice.map((t) => Number(t.total || 0)));
  const slotW = innerW / Math.max(slice.length, 4);
  const barW = Math.min(28, Math.max(10, slotW * 0.56));

  return (
    <div className="analytics-chart-wrap">
      {hovered && (
        <div className="analytics-tooltip" role="status">
          <strong>{hovered.date}</strong>: {hovered.total} event(s) ({hovered.success} success, {hovered.failure} failure)
        </div>
      )}
      <svg viewBox={`0 0 ${width} ${height}`} className="analytics-svg" role="img" aria-label="Audit activity trend chart">
        <line x1={padX} y1={padTop} x2={width - padX} y2={padTop} className="analytics-svg-axis" strokeDasharray="3 3" strokeWidth="1" />
        <line x1={padX} y1={padTop + innerH / 2} x2={width - padX} y2={padTop + innerH / 2} className="analytics-svg-axis" strokeDasharray="3 3" strokeWidth="1" />
        <line x1={padX} y1={padTop + innerH} x2={width - padX} y2={padTop + innerH} className="analytics-svg-axis" strokeWidth="1" />
        <line x1={padX} y1={padTop} x2={padX} y2={padTop + innerH} className="analytics-svg-axis" strokeWidth="1" />
        <text x={padX - 6} y={padTop + 4} textAnchor="end" fontSize="10" className="analytics-svg-subtitle">{maxTotal}</text>
        <text x={padX - 6} y={padTop + innerH} textAnchor="end" fontSize="10" className="analytics-svg-subtitle">0</text>
        {slice.map((row, idx) => {
          const total = Number(row.total || 0);
          const failure = Number(row.failure || 0);
          const success = Math.max(0, total - failure);
          const barH = total > 0 ? Math.max(4, (total / maxTotal) * innerH) : 0;
          const failH = failure > 0 ? Math.max(3, (failure / maxTotal) * innerH) : 0;
          const successH = Math.max(0, barH - failH);
          const centerOffset = slice.length < 4 ? (innerW - slice.length * slotW) / 2 : 0;
          const x = padX + centerOffset + idx * slotW + (slotW - barW) / 2;
          const yTotal = padTop + innerH - barH;
          const ySuccess = padTop + innerH - successH;

          return (
            <g
              key={row.date}
              tabIndex={0}
              role="button"
              aria-label={`${row.date}: ${total} audit events (${success} success, ${failure} failure)`}
              onMouseEnter={() => setHovered(row)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(row)}
              style={{ cursor: 'pointer' }}
            >
              {successH > 0 && (
                <rect
                  x={x}
                  y={ySuccess}
                  width={barW}
                  height={successH}
                  rx="3"
                  fill="var(--chart-1)"
                />
              )}
              {failH > 0 && (
                <rect
                  x={x}
                  y={yTotal}
                  width={barW}
                  height={failH}
                  rx="3"
                  fill="var(--chart-3)"
                />
              )}
            </g>
          );
        })}
      </svg>
      <div className="analytics-axis-labels">
        <span>{slice[0].date}</span>
        <span>Success (Green) / Failure (Gold) • Peak: {maxTotal}</span>
        <span>{slice[slice.length - 1].date}</span>
      </div>
    </div>
  );
}

export function SuperAdminAnalytics() {
  const [range, setRange] = useState('30d');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async (selectedRange = range) => {
    setLoading(true);
    setError('');
    try {
      const data = await getSuperAdminAnalytics(selectedRange);
      setAnalytics(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load Super Admin analytics.'));
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    loadAnalytics(range);
  }, [range, loadAnalytics]);

  return (
    <div style={{ display: 'grid', gap: 18, marginTop: 18 }}>
      <div className="card-panel" style={{ padding: 16, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="page-actions" role="group" aria-label="Analytics date range filter">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`btn btn-sm ${range === opt.value ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setRange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="page-actions" aria-label="Super Admin quick actions">
          <Link to="/admin/users?action=create" className="btn btn-primary btn-sm">
            <PlusCircle size={14} />
            <span>Create User</span>
          </Link>
          <Link to="/admin/users" className="btn btn-secondary btn-sm">
            <Users size={14} />
            <span>Manage Users</span>
          </Link>
          <Link to="/admin/audit-logs" className="btn btn-secondary btn-sm">
            <ShieldCheck size={14} />
            <span>View Audit Logs</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadAnalytics(range)}>
            Retry
          </button>
        </div>
      )}

      {loading && !analytics && (
        <div className="card-panel">
          <div className="panel-state">
            <span className="spinner" />
            <span>Loading system analytics...</span>
          </div>
        </div>
      )}

      {analytics && (
        <div className="analytics-grid">
          <article className="profile-card">
            <h2>User Growth Over Time</h2>
            <UserGrowthLineChart points={analytics.userGrowth} />
          </article>

          <article className="profile-card">
            <h2>Role-Wise User Distribution</h2>
            <RoleDistributionDonut items={analytics.roleDistribution} />
          </article>

          <article className="profile-card">
            <h2>Department-Wise Student Distribution</h2>
            <DepartmentStudentsBarChart departments={analytics.departmentStudents} />
          </article>

          <article className="profile-card">
            <h2>Active vs Inactive Users</h2>
            <ActiveVsInactiveChart stats={analytics.activeVsInactive} />
          </article>

          <article className="profile-card">
            <h2>Audit Activity Trends</h2>
            <AuditTrendsChart trends={analytics.auditTrends} />
          </article>

          <article className="profile-card">
            <h2>Recent Registrations</h2>
            {analytics.recentRegistrations?.length > 0 ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Registered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.recentRegistrations.map((u) => (
                      <tr key={u.id}>
                        <td><strong>{u.name}</strong></td>
                        <td style={{ textTransform: 'capitalize' }}>{String(u.role).replace(/_/g, ' ')}</td>
                        <td><StatusBadge status={String(u.isActive)} /></td>
                        <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="subtext">No recent registrations in this date range.</p>
            )}
          </article>
        </div>
      )}
    </div>
  );
}
