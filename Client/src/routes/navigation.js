export const CORE_ROUTE_ROLES = {
  departments: ['super_admin', 'admin', 'principal', 'hod', 'staff'],
  courses: ['super_admin', 'admin', 'principal', 'hod', 'staff'],
  batches: ['super_admin', 'admin', 'principal', 'hod', 'staff'],
  subjects: ['super_admin', 'admin', 'principal', 'hod', 'staff'],
  sections: ['super_admin', 'admin', 'principal', 'hod', 'staff'],
  staff: ['super_admin', 'admin', 'principal', 'hod', 'staff'],
  students: ['super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent'],
  parents: ['super_admin', 'admin', 'principal', 'hod', 'parent']
};

export const ACADEMIC_ROUTE_ROLES = {
  timetable: ['super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent'],
  attendance: ['super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent'],
  examinations: ['super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent'],
  marks: ['super_admin', 'admin', 'principal', 'hod', 'staff'],
  results: ['super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent'],
  calendar: ['super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent']
};

export const CORE_NAV_ITEMS = [
  { key: 'departments', label: 'Departments', to: '/core/departments', roles: CORE_ROUTE_ROLES.departments },
  { key: 'courses', label: 'Courses', to: '/core/courses', roles: CORE_ROUTE_ROLES.courses },
  { key: 'batches', label: 'Batches', to: '/core/batches', roles: CORE_ROUTE_ROLES.batches },
  { key: 'subjects', label: 'Subjects', to: '/core/subjects', roles: CORE_ROUTE_ROLES.subjects },
  { key: 'sections', label: 'Classes & Sections', to: '/core/sections', roles: CORE_ROUTE_ROLES.sections },
  { key: 'staff', label: 'Staff & Faculty', to: '/core/staff', roles: CORE_ROUTE_ROLES.staff },
  { key: 'students', label: 'Students', to: '/core/students', roles: CORE_ROUTE_ROLES.students },
  { key: 'parents', label: 'Parents', to: '/core/parents', roles: CORE_ROUTE_ROLES.parents }
];

export const ACADEMIC_NAV_ITEMS = [
  { key: 'timetable', label: 'Timetable', to: '/academic/timetable', roles: ACADEMIC_ROUTE_ROLES.timetable },
  { key: 'attendance', label: 'Attendance', to: '/academic/attendance', roles: ACADEMIC_ROUTE_ROLES.attendance },
  { key: 'examinations', label: 'Examinations', to: '/academic/examinations', roles: ACADEMIC_ROUTE_ROLES.examinations },
  { key: 'marks', label: 'Marks & Upload', to: '/academic/marks', roles: ACADEMIC_ROUTE_ROLES.marks },
  { key: 'results', label: 'Results & SGPA', to: '/academic/results', roles: ACADEMIC_ROUTE_ROLES.results },
  { key: 'calendar', label: 'Academic Calendar', to: '/academic/calendar', roles: ACADEMIC_ROUTE_ROLES.calendar }
];

export function getCoreNavItemsForRole(role) {
  if (!role) return [];
  return CORE_NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function getAcademicNavItemsForRole(role) {
  if (!role) return [];
  return ACADEMIC_NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function canManageStructure(role) {
  return role === 'super_admin' || role === 'admin';
}

export function canManageSubjects(role) {
  return role === 'super_admin' || role === 'admin' || role === 'hod';
}

export function canVerifyParentMappings(role) {
  return role === 'super_admin' || role === 'admin' || role === 'principal';
}

export function canManageTimetableOrExams(role) {
  return role === 'super_admin' || role === 'admin' || role === 'hod';
}

export function canMarkAttendance(role) {
  return ['super_admin', 'admin', 'hod', 'staff'].includes(role);
}

export function canLockAttendance(role) {
  return ['super_admin', 'admin', 'principal'].includes(role);
}

export function canEditMarks(role) {
  return ['super_admin', 'admin', 'hod', 'staff'].includes(role);
}

export function canPublishResults(role) {
  return ['super_admin', 'admin', 'principal', 'hod'].includes(role);
}

export function canManageCalendar(role) {
  return ['super_admin', 'admin', 'principal', 'hod'].includes(role);
}
