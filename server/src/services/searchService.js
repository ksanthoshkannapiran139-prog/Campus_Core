import { listStudents } from './studentService.js';
import { listStaff } from './staffService.js';
import { listDepartments } from './departmentService.js';
import { listCourses } from './courseService.js';
import { listSubjects } from './subjectService.js';
import { SEARCHABLE_ENTITY_TYPES } from '../validators/searchValidator.js';

const STAFF_SEARCH_ROLES = new Set(['super_admin', 'admin', 'hod']);

function formatStudentDto(student) {
  const name = student.user?.name || student.rollNumber;
  const deptCode = student.department?.code || '';
  const courseCode = student.course?.code || '';
  const secName = student.section?.name ? `Sec ${student.section.name}` : '';
  const metaParts = [student.rollNumber, courseCode || deptCode, secName].filter(Boolean);

  return {
    id: student._id?.toString(),
    type: 'student',
    title: name,
    subtitle: metaParts.join(' • '),
    rollNumber: student.rollNumber,
    admissionNumber: student.admissionNumber,
    currentSemester: student.currentSemester,
    academicStatus: student.academicStatus,
    department: student.department
      ? { _id: student.department._id?.toString(), name: student.department.name, code: student.department.code }
      : null,
    course: student.course
      ? { _id: student.course._id?.toString(), name: student.course.name, code: student.course.code }
      : null,
    section: student.section
      ? { _id: student.section._id?.toString(), name: student.section.name, semester: student.section.semester }
      : null
  };
}

function formatStaffDto(staff) {
  const name = staff.user?.name || staff.employeeId;
  const deptCode = staff.department?.code || '';
  const metaParts = [staff.employeeId, staff.designation, deptCode].filter(Boolean);

  return {
    id: staff._id?.toString(),
    type: 'staff',
    title: name,
    subtitle: metaParts.join(' • '),
    employeeId: staff.employeeId,
    designation: staff.designation,
    employmentStatus: staff.employmentStatus,
    department: staff.department
      ? { _id: staff.department._id?.toString(), name: staff.department.name, code: staff.department.code }
      : null
  };
}

function formatDepartmentDto(dept) {
  return {
    id: dept._id?.toString(),
    type: 'department',
    title: dept.name,
    subtitle: dept.code,
    code: dept.code,
    name: dept.name,
    isActive: dept.isActive
  };
}

function formatCourseDto(course) {
  const deptCode = course.department?.code || '';
  const metaParts = [course.code, deptCode, course.degreeType].filter(Boolean);

  return {
    id: course._id?.toString(),
    type: 'course',
    title: course.name,
    subtitle: metaParts.join(' • '),
    code: course.code,
    name: course.name,
    degreeType: course.degreeType,
    department: course.department
      ? { _id: course.department._id?.toString(), name: course.department.name, code: course.department.code }
      : null
  };
}

function formatSubjectDto(subject) {
  const courseCode = subject.course?.code || '';
  const semLabel = subject.semester ? `Sem ${subject.semester}` : '';
  const metaParts = [subject.code, courseCode, semLabel].filter(Boolean);

  return {
    id: subject._id?.toString(),
    type: 'subject',
    title: subject.name,
    subtitle: metaParts.join(' • '),
    code: subject.code,
    name: subject.name,
    semester: subject.semester,
    subjectType: subject.type,
    department: subject.department
      ? { _id: subject.department._id?.toString(), name: subject.department.name, code: subject.department.code }
      : null,
    course: subject.course
      ? { _id: subject.course._id?.toString(), name: subject.course.name, code: subject.course.code }
      : null
  };
}

function emptyGroup(page, limit) {
  return {
    items: [],
    total: 0,
    page,
    limit,
    hasMore: false
  };
}

function buildGroupResult(paginatedResult, mapper) {
  const total = paginatedResult?.meta?.total || 0;
  const page = paginatedResult?.meta?.page || 1;
  const limit = paginatedResult?.meta?.limit || 5;
  return {
    items: (paginatedResult?.items || []).map(mapper),
    total,
    page,
    limit,
    hasMore: Boolean(paginatedResult?.meta?.hasNextPage)
  };
}

export async function searchGlobal({ q, types, page = 1, limit = 5 }, user) {
  const requestedTypes = types
    ? new Set(
        types
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    : new Set(SEARCHABLE_ENTITY_TYPES);

  const listQuery = { search: q, page, limit };

  const [studentsRes, staffRes, departmentsRes, coursesRes, subjectsRes] = await Promise.all([
    requestedTypes.has('students') ? listStudents(listQuery, user) : Promise.resolve(null),
    requestedTypes.has('staff') && STAFF_SEARCH_ROLES.has(user.role)
      ? listStaff(listQuery, user)
      : Promise.resolve(null),
    requestedTypes.has('departments') ? listDepartments(listQuery, user) : Promise.resolve(null),
    requestedTypes.has('courses') ? listCourses(listQuery, user) : Promise.resolve(null),
    requestedTypes.has('subjects') ? listSubjects(listQuery, user) : Promise.resolve(null)
  ]);

  const groups = {
    students: studentsRes ? buildGroupResult(studentsRes, formatStudentDto) : emptyGroup(page, limit),
    staff: staffRes ? buildGroupResult(staffRes, formatStaffDto) : emptyGroup(page, limit),
    departments: departmentsRes
      ? buildGroupResult(departmentsRes, formatDepartmentDto)
      : emptyGroup(page, limit),
    courses: coursesRes ? buildGroupResult(coursesRes, formatCourseDto) : emptyGroup(page, limit),
    subjects: subjectsRes ? buildGroupResult(subjectsRes, formatSubjectDto) : emptyGroup(page, limit)
  };

  const totalResults = Object.values(groups).reduce((sum, g) => sum + g.items.length, 0);

  return {
    query: q,
    page,
    limit,
    totalResults,
    groups
  };
}
