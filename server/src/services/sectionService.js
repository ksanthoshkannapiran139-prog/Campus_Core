import { Section } from '../models/sectionModel.js';
import { Batch } from '../models/batchModel.js';
import { Course } from '../models/courseModel.js';
import { Staff } from '../models/staffModel.js';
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

async function resolveBatchHierarchy(batchId, semester) {
  const batch = await findOrFail(Batch, batchId, 'Batch');
  const course = await findOrFail(Course, batch.course, 'Course');

  if (semester > course.totalSemesters) {
    throw new AppError(
      `Semester cannot exceed course total semesters (${course.totalSemesters})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  return {
    batch: batch._id,
    course: course._id,
    department: course.department
  };
}

export async function listSections(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  let filter = {};
  if (query.department) filter.department = query.department;
  if (query.course) filter.course = query.course;
  if (query.batch) filter.batch = query.batch;
  if (query.semester !== undefined) filter.semester = Number(query.semester);
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';

  if (scope.type === 'department' || scope.type === 'staff') {
    if (query.department && query.department !== scope.departmentId) {
      return emptyPaginated(query);
    }
    filter.department = scope.departmentId;
  } else if (scope.type === 'students') {
    filter._id = { $in: scope.sectionIds };
  }

  filter = applySearchFilter(filter, query.search, ['name', 'room']);

  return listPaginated(Section, filter, query, {
    sort: { semester: 1, name: 1 },
    populate: [
      { path: 'department', select: 'name code' },
      { path: 'course', select: 'name code' },
      { path: 'batch', select: 'name startYear endYear' },
      { path: 'classAdvisor', select: 'employeeId designation user', populate: { path: 'user', select: 'name email' } }
    ]
  });
}

export async function getSectionById(id, user) {
  const section = await Section.findById(id)
    .populate('department', 'name code')
    .populate('course', 'name code')
    .populate('batch', 'name startYear endYear')
    .populate({ path: 'classAdvisor', select: 'employeeId designation user', populate: { path: 'user', select: 'name email' } });

  if (!section) {
    throw new AppError('Section not found', 404, 'NOT_FOUND');
  }

  const scope = await getAcademicScope(user);
  const deptId = section.department?._id?.toString() || section.department?.toString();
  if (
    ((scope.type === 'department' || scope.type === 'staff') && deptId !== scope.departmentId) ||
    (scope.type === 'students' && !scope.sectionIds.includes(id)) ||
    scope.type === 'empty'
  ) {
    throw new AppError('You do not have permission to view this section', 403, 'FORBIDDEN');
  }

  return section;
}

export async function createSection(payload) {
  const hierarchy = await resolveBatchHierarchy(payload.batch, payload.semester);

  if (payload.classAdvisor) {
    const advisor = await findOrFail(Staff, payload.classAdvisor, 'Staff');
    if (advisor.department.toString() !== hierarchy.department.toString()) {
      throw new AppError('Class advisor must belong to the section department', 400, 'VALIDATION_ERROR');
    }
  }

  try {
    const section = await Section.create({
      ...payload,
      ...hierarchy,
      name: payload.name.toUpperCase()
    });
    return section.populate([
      { path: 'department', select: 'name code' },
      { path: 'course', select: 'name code' },
      { path: 'batch', select: 'name startYear endYear' }
    ]);
  } catch (error) {
    rethrowDuplicateError(error, 'A section with this name already exists for the selected batch and semester');
  }
}

export async function updateSection(id, payload) {
  const section = await findOrFail(Section, id, 'Section');
  const nextBatch = payload.batch || section.batch;
  const nextSemester = payload.semester ?? section.semester;
  const hierarchy = await resolveBatchHierarchy(nextBatch, nextSemester);

  if (payload.classAdvisor) {
    const advisor = await findOrFail(Staff, payload.classAdvisor, 'Staff');
    if (advisor.department.toString() !== hierarchy.department.toString()) {
      throw new AppError('Class advisor must belong to the section department', 400, 'VALIDATION_ERROR');
    }
  }

  Object.assign(section, payload, hierarchy);
  if (payload.name) {
    section.name = payload.name.toUpperCase();
  }

  try {
    await section.save();
    return section.populate([
      { path: 'department', select: 'name code' },
      { path: 'course', select: 'name code' },
      { path: 'batch', select: 'name startYear endYear' }
    ]);
  } catch (error) {
    rethrowDuplicateError(error, 'A section with this name already exists for the selected batch and semester');
  }
}

export async function deleteSection(id) {
  const section = await findOrFail(Section, id, 'Section');
  const studentLinked = await Student.exists({ section: id });
  if (studentLinked) {
    throw new AppError(
      'Cannot delete section with enrolled students; deactivate it instead',
      409,
      'RESOURCE_IN_USE'
    );
  }
  await section.deleteOne();
}
