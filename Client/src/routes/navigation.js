export const ACTIVE_ROLES = ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent'];

export const CORE_ROUTE_ROLES = {
  departments: ['super_admin', 'admin', 'hod'],
  courses: ['super_admin', 'admin'],
  batches: ['super_admin', 'admin'],
  subjects: ['super_admin', 'admin', 'hod', 'staff'],
  sections: ['super_admin', 'admin', 'hod', 'staff'],
  staff: ['super_admin', 'admin', 'hod'],
  students: ['super_admin', 'admin', 'hod', 'staff'],
  parents: ['super_admin', 'admin', 'parent']
};

export const ACADEMIC_ROUTE_ROLES = {
  timetable: ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent'],
  attendance: ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent'],
  examinations: ['super_admin', 'admin', 'hod', 'student'],
  marks: ['super_admin', 'admin', 'staff'],
  results: ['super_admin', 'admin', 'hod', 'student', 'parent'],
  calendar: ['super_admin', 'admin']
};

export const FINANCE_ROUTE_ROLES = {
  fees: ['super_admin', 'admin', 'student', 'parent']
};

export const DOCUMENT_ROUTE_ROLES = {
  documents: ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent']
};

export const NOTIFICATION_ROUTE_ROLES = {
  notifications: ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent']
};

export const COMMUNICATION_ROUTE_ROLES = {
  campusconnect: ACTIVE_ROLES
};

export const ADMIN_ROUTE_ROLES = {
  users: ['super_admin', 'admin'],
  auditLogs: ['super_admin', 'admin'],
  profile: ACTIVE_ROLES
};

const CORE_NAV_ITEMS = [
  {
    key: 'departments',
    label: 'Departments',
    roleLabels: { hod: 'My Department' },
    to: '/core/departments',
    roles: ['admin', 'hod']
  },
  {
    key: 'courses',
    label: 'Courses',
    to: '/core/courses',
    roles: ['admin']
  },
  {
    key: 'batches',
    label: 'Batches',
    to: '/core/batches',
    roles: ['admin']
  },
  {
    key: 'subjects',
    label: 'Subjects',
    roleLabels: { staff: 'My Subjects' },
    to: '/core/subjects',
    roles: ['admin', 'hod', 'staff']
  },
  {
    key: 'sections',
    label: 'Classes & Sections',
    roleLabels: { staff: 'My Sections' },
    to: '/core/sections',
    roles: ['admin', 'hod', 'staff']
  },
  {
    key: 'staff',
    label: 'Staff & Faculty',
    roleLabels: { hod: 'Department Staff' },
    to: '/core/staff',
    roles: ['admin', 'hod']
  },
  {
    key: 'students',
    label: 'Students',
    roleLabels: { hod: 'Department Students', staff: 'My Students' },
    to: '/core/students',
    roles: ['admin', 'hod', 'staff']
  },
  {
    key: 'parents',
    label: 'Parents',
    roleLabels: { parent: 'My Children' },
    to: '/core/parents',
    roles: ['admin', 'parent']
  }
];

const ACADEMIC_NAV_ITEMS = [
  {
    key: 'timetable',
    label: 'Timetable',
    roleLabels: { student: 'My Timetable' },
    to: '/academic/timetable',
    roles: ['admin', 'hod', 'staff', 'student', 'parent']
  },
  {
    key: 'attendance',
    label: 'Attendance',
    roleLabels: { student: 'My Attendance' },
    to: '/academic/attendance',
    roles: ['admin', 'hod', 'staff', 'student', 'parent']
  },
  {
    key: 'examinations',
    label: 'Examinations',
    roleLabels: { hod: 'Examination Overview' },
    to: '/academic/examinations',
    roles: ['admin', 'hod', 'student']
  },
  {
    key: 'marks',
    label: 'Marks & Upload',
    to: '/academic/marks',
    roles: ['admin', 'staff']
  },
  {
    key: 'results',
    label: 'Results & SGPA',
    roleLabels: { hod: 'Department Results', student: 'My Results', parent: 'Results' },
    to: '/academic/results',
    roles: ['admin', 'hod', 'student', 'parent']
  },
  {
    key: 'calendar',
    label: 'Academic Calendar',
    to: '/academic/calendar',
    roles: ['admin']
  }
];

const FINANCE_NAV_ITEMS = [
  {
    key: 'fees',
    label: 'Fees & Invoices',
    roleLabels: { student: 'My Fees', parent: 'Fee Dues' },
    to: '/finance/fees',
    roles: ['admin', 'student', 'parent']
  }
];

const DOCUMENT_NAV_ITEMS = [
  {
    key: 'documents',
    label: 'Documents & Files',
    roleLabels: { student: 'My Documents', parent: 'Documents' },
    to: '/documents',
    roles: ['admin', 'hod', 'staff', 'student', 'parent']
  }
];

const NOTIFICATION_NAV_ITEMS = [
  {
    key: 'notifications',
    label: 'Notifications',
    to: '/notifications',
    roles: ['admin', 'hod', 'staff', 'student', 'parent']
  }
];

const COMMUNICATION_NAV_ITEMS = [
  {
    key: 'campusconnect',
    label: 'CampusConnect',
    to: '/campusconnect',
    roles: ACTIVE_ROLES
  }
];

const ADMIN_NAV_ITEMS = [
  { key: 'users', label: 'User Management', to: '/admin/users', roles: ['super_admin'] },
  { key: 'auditLogs', label: 'Audit Logs', to: '/admin/audit-logs', roles: ['super_admin'] }
];

function mapItemsForRole(items, role) {
  if (!role || !ACTIVE_ROLES.includes(role)) return [];
  return items
    .filter((item) => item.roles.includes(role))
    .map((item) => ({
      ...item,
      label: item.roleLabels?.[role] || item.label
    }));
}

export function getCoreNavItemsForRole(role) {
  return mapItemsForRole(CORE_NAV_ITEMS, role);
}

export function getAcademicNavItemsForRole(role) {
  return mapItemsForRole(ACADEMIC_NAV_ITEMS, role);
}

export function getFinanceNavItemsForRole(role) {
  return mapItemsForRole(FINANCE_NAV_ITEMS, role);
}

export function getDocumentNavItemsForRole(role) {
  return mapItemsForRole(DOCUMENT_NAV_ITEMS, role);
}

export function getNotificationNavItemsForRole(role) {
  return mapItemsForRole(NOTIFICATION_NAV_ITEMS, role);
}

export function getCommunicationNavItemsForRole(role) {
  return mapItemsForRole(COMMUNICATION_NAV_ITEMS, role);
}

export function getAdminNavItemsForRole(role) {
  return mapItemsForRole(ADMIN_NAV_ITEMS, role);
}

export function canUploadDocuments(role) {
  return ['super_admin', 'admin', 'hod', 'staff', 'student'].includes(role);
}

export function canManageUsers(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canManageFees(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canGrantFeeWaiver(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canManageStructure(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canManageSubjects(role) {
  return role === 'super_admin' || role === 'admin' || role === 'hod';
}

export function canVerifyParentMappings(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canManageTimetable(role) {
  return role === 'super_admin' || role === 'admin' || role === 'hod';
}

export function canManageExaminations(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canMarkAttendance(role) {
  return ['super_admin', 'admin', 'hod', 'staff'].includes(role);
}

export function canLockAttendance(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canEditMarks(role) {
  return ['super_admin', 'admin', 'staff'].includes(role);
}

export function canPublishResults(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canManageCalendar(role) {
  return role === 'super_admin' || role === 'admin';
}
