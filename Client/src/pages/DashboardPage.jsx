import { useEffect, useState } from 'react';
import { Activity, Building2, GraduationCap, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getDashboardSummary } from '../services/dashboardService.js';
import { getApiErrorMessage } from '../hooks/useResourceList.js';

const roleTitles = {
  super_admin: 'Super Administrator overview',
  admin: 'College administration overview',
  principal: 'Principal overview',
  hod: 'Department overview',
  staff: 'Faculty workspace',
  student: 'Student dashboard',
  parent: 'Parent portal'
};

const roleCards = {
  super_admin: ['College administration', 'User management', 'System overview', 'Audit logs'],
  admin: ['College operations', 'Departments', 'Users', 'Recent activity'],
  principal: ['College performance', 'Department summaries', 'Attendance', 'Examinations'],
  hod: ['Department students', 'Faculty', 'Department attendance', 'Subject performance'],
  staff: ['Assigned classes', 'Attendance entry', 'Timetable', 'Student information'],
  student: ['Attendance', 'Timetable', 'Examination results', 'Fees'],
  parent: ['Linked students', 'Attendance', 'Results', 'Fee status']
};

export function DashboardPage() {
  const { user } = useAuth();
  const role = user?.role;
  const title = roleTitles[role] || 'Campus overview';
  const fallbackCards = (roleCards[role] || []).map((label) => ({ label, value: '—' }));

  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadSummary() {
      setLoading(true);
      setError('');
      try {
        const data = await getDashboardSummary();
        if (active && Array.isArray(data?.metrics) && data.metrics.length > 0) {
          setMetrics(data.metrics);
        }
      } catch (err) {
        if (active) {
          setError(getApiErrorMessage(err, 'Unable to load dashboard metrics.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    if (role) {
      loadSummary();
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [role]);

  const cards = metrics || fallbackCards;

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">CampusCore workspace</p>
          <h1>{title}</h1>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="summary-grid" aria-label="Workspace summary">
        {cards.slice(0, 4).map((card, index) => {
          const Icon = [Building2, Users, GraduationCap, Activity][index % 4];
          return (
            <article className="summary-card" key={card.label}>
              <div className="summary-icon"><Icon size={20} /></div>
              <div>
                <span>{card.label}</span>
                <strong>{loading && !metrics ? '...' : card.value}</strong>
              </div>
            </article>
          );
        })}
      </div>

      <article className="empty-panel">
        <div className="empty-panel-icon"><Activity size={22} /></div>
        <h2>Core Management active</h2>
        <p>
          Use the navigation menu to manage departments, courses, batches, subjects, sections,
          faculty, students, and verified parent mappings permitted for your role.
        </p>
      </article>
    </section>
  );
}
