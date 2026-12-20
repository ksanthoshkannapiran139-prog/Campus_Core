import { AcademicEvent } from '../models/academicEventModel.js';
import { Department } from '../models/departmentModel.js';
import { AppError } from '../utils/appError.js';
import { emptyPaginated, findOrFail, listPaginated } from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId } from '../utils/scopeUtils.js';

const CALENDAR_POPULATE = [
  { path: 'department', select: 'name code' },
  { path: 'createdBy', select: 'name email role' }
];

export async function listCalendarEvents(query, user) {
  const scope = await getAcademicScope(user);
  const filter = {};

  if (query.eventType) filter.eventType = query.eventType;
  if (query.academicYear) filter.academicYear = query.academicYear;
  if (query.department) filter.department = query.department;

  if (query.fromDate || query.toDate) {
    if (query.fromDate) filter.endDate = { $gte: new Date(query.fromDate) };
    if (query.toDate) filter.startDate = { $lte: new Date(query.toDate) };
  }

  if (!['super_admin', 'admin', 'principal'].includes(user.role)) {
    filter.targetRoles = user.role;
    if (scope.type === 'department' || scope.type === 'staff') {
      filter.$or = [{ department: null }, { department: scope.departmentId }];
    } else if (scope.type === 'students') {
      filter.$or = [{ department: null }, { department: { $in: scope.departmentIds } }];
    } else if (scope.type === 'empty') {
      filter.department = null;
    }
  }

  return listPaginated(AcademicEvent, filter, query, {
    sort: { startDate: 1 },
    populate: CALENDAR_POPULATE
  });
}

export async function getCalendarEventById(id, user) {
  const event = await AcademicEvent.findById(id).populate(CALENDAR_POPULATE);
  if (!event) {
    throw new AppError('Academic calendar event not found', 404, 'NOT_FOUND');
  }

  if (!['super_admin', 'admin', 'principal'].includes(user.role)) {
    if (!event.targetRoles.includes(user.role)) {
      throw new AppError('You do not have permission to view this calendar event', 403, 'FORBIDDEN');
    }
    if (event.department) {
      const deptId = event.department._id?.toString() || event.department.toString();
      const scope = await getAcademicScope(user);
      const allowed =
        ((scope.type === 'department' || scope.type === 'staff') && scope.departmentId === deptId) ||
        (scope.type === 'students' && scope.departmentIds.includes(deptId));
      if (!allowed) {
        throw new AppError('You do not have permission to view this calendar event', 403, 'FORBIDDEN');
      }
    }
  }

  return event;
}

export async function createCalendarEvent(payload, user) {
  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (!payload.department || payload.department !== hodDeptId) {
      throw new AppError(
        'HOD can only create department-level events within their assigned department',
        403,
        'FORBIDDEN'
      );
    }
  }

  if (payload.department) {
    await findOrFail(Department, payload.department, 'Department');
  }

  const created = await AcademicEvent.create({
    ...payload,
    department: payload.department || null,
    createdBy: user._id
  });

  return AcademicEvent.findById(created._id).populate(CALENDAR_POPULATE);
}

export async function updateCalendarEvent(id, payload, user) {
  const event = await findOrFail(AcademicEvent, id, 'AcademicEvent');

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (!event.department || event.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only update department-level events within their assigned department', 403, 'FORBIDDEN');
    }
    if (payload.department !== undefined && payload.department !== hodDeptId) {
      throw new AppError('HOD cannot change a department event to college-wide or another department', 403, 'FORBIDDEN');
    }
  }

  if (payload.department) {
    await findOrFail(Department, payload.department, 'Department');
  }

  const nextStart = payload.startDate ?? event.startDate;
  const nextEnd = payload.endDate ?? event.endDate;
  if (nextEnd < nextStart) {
    throw new AppError('End date must be on or after start date', 400, 'VALIDATION_ERROR');
  }

  Object.assign(event, payload);
  await event.save();

  return AcademicEvent.findById(event._id).populate(CALENDAR_POPULATE);
}

export async function deleteCalendarEvent(id, user) {
  const event = await findOrFail(AcademicEvent, id, 'AcademicEvent');

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (!event.department || event.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only delete department-level events within their assigned department', 403, 'FORBIDDEN');
    }
  }

  await event.deleteOne();
}
