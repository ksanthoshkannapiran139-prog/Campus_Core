import { Subject } from '../models/subjectModel.js';
import { Department } from '../models/departmentModel.js';
import { Course } from '../models/courseModel.js';
import { Staff } from '../models/staffModel.js';
import { AppError } from '../utils/appError.js';
import {
  applySearchFilter,
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId } from '../utils/scopeUtils.js';

export async function listSubjects(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  let filter = {};
  if (query.department) filter.department = query.department;
  if (query.course) filter.course = query.course;
  if (query.semester !== undefined) filter.semester = Number(query.semester);
  if (query.type) filter.type = query.type;
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';

  if (scope.type === 'department' || scope.type === 'staff') {
    if (query.department && query.department !== scope.departmentId) {
      return emptyPaginated(query);
    }
    filter.department = scope.departmentId;
  } else if (scope.type === 'students') {
    if (query.course && !scope.courseIds.includes(query.course)) {
      return emptyPaginated(query);
    }
    filter.course = query.course || { $in: scope.courseIds };
  }

  filter = applySearchFilter(filter, query.search, ['name', 'code']);

  return listPaginated(Subject, filter, query, {
    sort: { semester: 1, code: 1 },
    populate: [
      { path: 'department', select: 'name code' },
      { path: 'course', select: 'name code totalSemesters' }
    ]
  });
}

export async function getSubjectById(id, user) {
  const subject = await Subject.findById(id)
    .populate('department', 'name code')
    .populate('course', 'name code totalSemesters');
  if (!subject) {
    throw new AppError('Subject not found', 404, 'NOT_FOUND');
  }

  const scope = await getAcademicScope(user);
  const deptId = subject.department?._id?.toString() || subject.department?.toString();
  const courseId = subject.course?._id?.toString() || subject.course?.toString();

  if (
    ((scope.type === 'department' || scope.type === 'staff') && deptId !== scope.departmentId) ||
    (scope.type === 'students' && !scope.courseIds.includes(courseId)) ||
    scope.type === 'empty'
  ) {
    throw new AppError('You do not have permission to view this subject', 403, 'FORBIDDEN');
  }

  return subject;
}

export async function createSubject(payload, user) {
  if (user?.role === 'hod') {
    const hodDepartmentId = await getHodDepartmentId(user);
    if (payload.department !== hodDepartmentId) {
      throw new AppError('HOD can only create subjects within their assigned department', 403, 'FORBIDDEN');
    }
  }

  const [, course] = await Promise.all([
    findOrFail(Department, payload.department, 'Department'),
    findOrFail(Course, payload.course, 'Course')
  ]);

  if (payload.semester > course.totalSemesters) {
    throw new AppError(
      `Semester cannot exceed course total semesters (${course.totalSemesters})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  try {
    const subject = await Subject.create({
      ...payload,
      code: payload.code.toUpperCase()
    });
    return subject.populate([
      { path: 'department', select: 'name code' },
      { path: 'course', select: 'name code totalSemesters' }
    ]);
  } catch (error) {
    rethrowDuplicateError(error, 'A subject with this code already exists');
  }
}

export async function updateSubject(id, payload, user) {
  const subject = await findOrFail(Subject, id, 'Subject');

  if (user?.role === 'hod') {
    const hodDepartmentId = await getHodDepartmentId(user);
    if (subject.department.toString() !== hodDepartmentId) {
      throw new AppError('HOD can only update subjects within their assigned department', 403, 'FORBIDDEN');
    }
    if (payload.department && payload.department !== hodDepartmentId) {
      throw new AppError('HOD cannot reassign a subject to another department', 403, 'FORBIDDEN');
    }
  }

  if (payload.department) {
    await findOrFail(Department, payload.department, 'Department');
  }

  const courseId = payload.course || subject.course;
  const course = await findOrFail(Course, courseId, 'Course');

  const nextSemester = payload.semester ?? subject.semester;
  if (nextSemester > course.totalSemesters) {
    throw new AppError(
      `Semester cannot exceed course total semesters (${course.totalSemesters})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const nextMax = payload.maxMarks ?? subject.maxMarks;
  const nextPass = payload.passMarks ?? subject.passMarks;
  if (nextPass > nextMax) {
    throw new AppError('Pass marks cannot exceed maximum marks', 400, 'VALIDATION_ERROR');
  }

  Object.assign(subject, payload);
  if (payload.code) {
    subject.code = payload.code.toUpperCase();
  }

  try {
    await subject.save();
    return subject.populate([
      { path: 'department', select: 'name code' },
      { path: 'course', select: 'name code totalSemesters' }
    ]);
  } catch (error) {
    rethrowDuplicateError(error, 'A subject with this code already exists');
  }
}

export async function deleteSubject(id) {
  const subject = await findOrFail(Subject, id, 'Subject');
  const assignedToStaff = await Staff.exists({ assignedSubjects: id });
  if (assignedToStaff) {
    throw new AppError(
      'Cannot delete subject assigned to staff; deactivate it instead',
      409,
      'RESOURCE_IN_USE'
    );
  }
  await subject.deleteOne();
}
