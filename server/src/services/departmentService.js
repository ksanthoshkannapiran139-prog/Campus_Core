import { Department } from '../models/departmentModel.js';
import { Course } from '../models/courseModel.js';
import { Subject } from '../models/subjectModel.js';
import { Section } from '../models/sectionModel.js';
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

export async function listDepartments(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  let filter = {};
  if (scope.type === 'department' || scope.type === 'staff') {
    filter._id = scope.departmentId;
  } else if (scope.type === 'students') {
    filter._id = { $in: scope.departmentIds };
  }

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true';
  }
  filter = applySearchFilter(filter, query.search, ['name', 'code']);

  return listPaginated(Department, filter, query, {
    sort: { name: 1 },
    populate: [{ path: 'hod', select: 'employeeId designation user', populate: { path: 'user', select: 'name email' } }]
  });
}

export async function getDepartmentById(id, user) {
  const department = await findOrFail(Department, id, 'Department');
  const scope = await getAcademicScope(user);

  if (
    ((scope.type === 'department' || scope.type === 'staff') && scope.departmentId !== id) ||
    (scope.type === 'students' && !scope.departmentIds.includes(id)) ||
    scope.type === 'empty'
  ) {
    throw new AppError('You do not have permission to view this department', 403, 'FORBIDDEN');
  }

  return department.populate({
    path: 'hod',
    select: 'employeeId designation user',
    populate: { path: 'user', select: 'name email' }
  });
}

export async function createDepartment(payload) {
  try {
    return await Department.create({
      ...payload,
      code: payload.code.toUpperCase()
    });
  } catch (error) {
    rethrowDuplicateError(error, 'A department with this code already exists');
  }
}

export async function updateDepartment(id, payload) {
  const department = await findOrFail(Department, id, 'Department');

  if (payload.hod) {
    const staff = await findOrFail(Staff, payload.hod, 'Staff');
    if (staff.department.toString() !== id) {
      throw new AppError('HOD must belong to the same department', 400, 'VALIDATION_ERROR');
    }
  }

  Object.assign(department, payload);
  if (payload.code) {
    department.code = payload.code.toUpperCase();
  }

  try {
    await department.save();
    return department.populate({
      path: 'hod',
      select: 'employeeId designation user',
      populate: { path: 'user', select: 'name email' }
    });
  } catch (error) {
    rethrowDuplicateError(error, 'A department with this code already exists');
  }
}

export async function deleteDepartment(id) {
  const department = await findOrFail(Department, id, 'Department');
  const [courseLinked, subjectLinked, sectionLinked, staffLinked, studentLinked] = await Promise.all([
    Course.exists({ department: id }),
    Subject.exists({ department: id }),
    Section.exists({ department: id }),
    Staff.exists({ department: id }),
    Student.exists({ department: id })
  ]);

  if (courseLinked || subjectLinked || sectionLinked || staffLinked || studentLinked) {
    throw new AppError(
      'Cannot delete department with linked courses, subjects, sections, staff, or students; deactivate it instead',
      409,
      'RESOURCE_IN_USE'
    );
  }

  await department.deleteOne();
}
