import { Course } from '../models/courseModel.js';
import { Department } from '../models/departmentModel.js';
import { Batch } from '../models/batchModel.js';
import { Subject } from '../models/subjectModel.js';
import { Section } from '../models/sectionModel.js';
import { Student } from '../models/studentModel.js';
import { AppError } from '../utils/appError.js';
import {
  applySearchFilter,
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope } from '../utils/scopeUtils.js';

export async function listCourses(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  let filter = {};
  if (query.department) filter.department = query.department;
  if (query.degreeType) filter.degreeType = query.degreeType;
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';

  if (scope.type === 'department' || scope.type === 'staff') {
    if (query.department && query.department !== scope.departmentId) {
      return emptyPaginated(query);
    }
    filter.department = scope.departmentId;
  } else if (scope.type === 'students') {
    filter._id = { $in: scope.courseIds };
  }

  filter = applySearchFilter(filter, query.search, ['name', 'code']);

  return listPaginated(Course, filter, query, {
    sort: { name: 1 },
    populate: [{ path: 'department', select: 'name code' }]
  });
}

export async function getCourseById(id, user) {
  const course = await Course.findById(id).populate('department', 'name code');
  if (!course) {
    throw new AppError('Course not found', 404, 'NOT_FOUND');
  }

  const scope = await getAcademicScope(user);
  const deptId = course.department?._id?.toString() || course.department?.toString();
  if (
    ((scope.type === 'department' || scope.type === 'staff') && deptId !== scope.departmentId) ||
    (scope.type === 'students' && !scope.courseIds.includes(id)) ||
    scope.type === 'empty'
  ) {
    throw new AppError('You do not have permission to view this course', 403, 'FORBIDDEN');
  }

  return course;
}

export async function createCourse(payload) {
  await findOrFail(Department, payload.department, 'Department');

  try {
    const course = await Course.create({
      ...payload,
      code: payload.code.toUpperCase()
    });
    return course.populate('department', 'name code');
  } catch (error) {
    rethrowDuplicateError(error, 'A course with this code already exists');
  }
}

export async function updateCourse(id, payload) {
  const course = await findOrFail(Course, id, 'Course');

  if (payload.department) {
    await findOrFail(Department, payload.department, 'Department');
  }

  Object.assign(course, payload);
  if (payload.code) {
    course.code = payload.code.toUpperCase();
  }

  try {
    await course.save();
    return course.populate('department', 'name code');
  } catch (error) {
    rethrowDuplicateError(error, 'A course with this code already exists');
  }
}

export async function deleteCourse(id) {
  const course = await findOrFail(Course, id, 'Course');
  const [batchLinked, subjectLinked, sectionLinked, studentLinked] = await Promise.all([
    Batch.exists({ course: id }),
    Subject.exists({ course: id }),
    Section.exists({ course: id }),
    Student.exists({ course: id })
  ]);

  if (batchLinked || subjectLinked || sectionLinked || studentLinked) {
    throw new AppError(
      'Cannot delete course with linked batches, subjects, sections, or students; deactivate it instead',
      409,
      'RESOURCE_IN_USE'
    );
  }

  await course.deleteOne();
}
