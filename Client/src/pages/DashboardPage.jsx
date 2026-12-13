import { Activity, Building2, GraduationCap, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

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
  const cards = roleCards[role] || [];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">CampusCore workspace</p>
          <h1>{title}</h1>
        </div>
      </div>

      <div className="summary-grid" aria-label="Workspace summary">
        {cards.slice(0, 4).map((card, index) => {
          const Icon = [Building2, Users, GraduationCap, Activity][index];
          return (
            <article className="summary-card" key={card}>
              <div className="summary-icon"><Icon size={20} /></div>
              <div>
                <span>{card}</span>
                <strong>—</strong>
              </div>
            </article>
          );
        })}
      </div>

      <article className="empty-panel">
        <div className="empty-panel-icon"><Activity size={22} /></div>
        <h2>Workspace ready</h2>
        <p>Additional CampusCore features will become available as their approved implementation phases are completed.</p>
      </article>
    </section>
  );
}
