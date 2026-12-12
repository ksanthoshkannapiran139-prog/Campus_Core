import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const roleRoutes = {
  super_admin: 'super-admin',
  admin: 'admin',
  principal: 'principal',
  hod: 'hod',
  staff: 'staff',
  student: 'student',
  parent: 'parent'
};

export function RoleDashboard() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={`/dashboard/${roleRoutes[user.role]}`} replace />;
}
