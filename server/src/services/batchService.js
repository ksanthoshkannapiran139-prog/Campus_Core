import { Batch } from '../models/batchModel.js';
import { Course } from '../models/courseModel.js';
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

export async function listBatches(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  let filter = {};
  if (query.course) filter.course = query.course;
  if (query.startYear !== undefined) filter.startYear = Number(query.startYear);
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';

  if (scope.type === 'department' || scope.type === 'staff') {
    const deptCourses = await Course.find({ department: scope.departmentId }).select('_id').lean();
    const allowedIds = deptCourses.map((c) => c._id.toString());
    if (query.course) {
      if (!allowedIds.includes(query.course)) {
        return emptyPaginated(query);
      }
      filter.course = query.course;
    } else {
      filter.course = { $in: allowedIds };
    }
  } else if (scope.type === 'students') {
    filter._id = { $in: scope.batchIds };
  }

  filter = applySearchFilter(filter, query.search, ['name']);

  return listPaginated(Batch, filter, query, {
    sort: { startYear: -1, name: 1 },
    populate: [{ path: 'course', select: 'name code totalSemesters department' }]
  });
}

export async function getBatchById(id, user) {
  const batch = await Batch.findById(id).populate({
    path: 'course',
    select: 'name code totalSemesters department',
    populate: { path: 'department', select: 'name code' }
  });
  if (!batch) {
    throw new AppError('Batch not found', 404, 'NOT_FOUND');
  }

  const scope = await getAcademicScope(user);
  const deptId = batch.course?.department?._id?.toString() || batch.course?.department?.toString();
  if (
    ((scope.type === 'department' || scope.type === 'staff') && deptId !== scope.departmentId) ||
    (scope.type === 'students' && !scope.batchIds.includes(id)) ||
    scope.type === 'empty'
  ) {
    throw new AppError('You do not have permission to view this batch', 403, 'FORBIDDEN');
  }

  return batch;
}

export async function createBatch(payload) {
  const course = await findOrFail(Course, payload.course, 'Course');
  if (payload.currentSemester > course.totalSemesters) {
    throw new AppError(
      `Current semester cannot exceed course total semesters (${course.totalSemesters})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  try {
    const batch = await Batch.create(payload);
    return batch.populate('course', 'name code totalSemesters department');
  } catch (error) {
    rethrowDuplicateError(error, 'A batch with this name already exists for the selected course');
  }
}

export async function updateBatch(id, payload) {
  const batch = await findOrFail(Batch, id, 'Batch');
  const courseId = payload.course || batch.course;
  const course = await findOrFail(Course, courseId, 'Course');

  const nextStart = payload.startYear ?? batch.startYear;
  const nextEnd = payload.endYear ?? batch.endYear;
  if (nextEnd < nextStart) {
    throw new AppError('End year must be greater than or equal to start year', 400, 'VALIDATION_ERROR');
  }

  const nextSemester = payload.currentSemester ?? batch.currentSemester;
  if (nextSemester > course.totalSemesters) {
    throw new AppError(
      `Current semester cannot exceed course total semesters (${course.totalSemesters})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  Object.assign(batch, payload);

  try {
    await batch.save();
    return batch.populate('course', 'name code totalSemesters department');
  } catch (error) {
    rethrowDuplicateError(error, 'A batch with this name already exists for the selected course');
  }
}

export async function deleteBatch(id) {
  const batch = await findOrFail(Batch, id, 'Batch');
  const [sectionLinked, studentLinked] = await Promise.all([
    Section.exists({ batch: id }),
    Student.exists({ batch: id })
  ]);

  if (sectionLinked || studentLinked) {
    throw new AppError(
      'Cannot delete batch with linked sections or students; deactivate it instead',
      409,
      'RESOURCE_IN_USE'
    );
  }

  await batch.deleteOne();
}
