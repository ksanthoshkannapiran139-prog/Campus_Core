import { Timetable } from '../models/timetableModel.js';
import { Section } from '../models/sectionModel.js';
import { Subject } from '../models/subjectModel.js';
import { Staff } from '../models/staffModel.js';
import { AppError } from '../utils/appError.js';
import { emptyPaginated, findOrFail, listPaginated } from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId } from '../utils/scopeUtils.js';

const TIMETABLE_POPULATE = [
  { path: 'department', select: 'name code' },
  { path: 'course', select: 'name code' },
  { path: 'batch', select: 'name startYear endYear' },
  { path: 'section', select: 'name semester room' },
  { path: 'subject', select: 'name code type credits' },
  { path: 'faculty', select: 'employeeId designation user', populate: { path: 'user', select: 'name email' } }
];

function isTimeOverlap(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

async function assertNoTimetableConflicts(candidate, excludeId = null) {
  const baseQuery = {
    academicYear: candidate.academicYear,
    dayOfWeek: candidate.dayOfWeek,
    isActive: true
  };
  if (excludeId) {
    baseQuery._id = { $ne: excludeId };
  }

  const orConditions = [
    { section: candidate.section },
    { faculty: candidate.faculty }
  ];
  const trimmedRoom = (candidate.room || '').trim();
  if (trimmedRoom) {
    orConditions.push({ room: new RegExp(`^${trimmedRoom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
  }

  const sameDaySlots = await Timetable.find({
    ...baseQuery,
    $or: orConditions
  }).lean();

  for (const existing of sameDaySlots) {
    const slotOverlap =
      existing.periodNumber === candidate.periodNumber ||
      isTimeOverlap(candidate.startTime, candidate.endTime, existing.startTime, existing.endTime);

    if (!slotOverlap) continue;

    if (existing.section.toString() === candidate.section.toString()) {
      throw new AppError('Section already has a class scheduled in this period or time range', 409, 'TIMETABLE_CONFLICT');
    }
    if (existing.faculty.toString() === candidate.faculty.toString()) {
      throw new AppError('Faculty member is already scheduled in this period or time range', 409, 'TIMETABLE_CONFLICT');
    }
    if (trimmedRoom && existing.room && existing.room.trim().toLowerCase() === trimmedRoom.toLowerCase()) {
      throw new AppError(`Room '${trimmedRoom}' is already booked in this period or time range`, 409, 'TIMETABLE_CONFLICT');
    }
  }
}

export async function listTimetables(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  const filter = {};
  if (query.academicYear) filter.academicYear = query.academicYear;
  if (query.department) filter.department = query.department;
  if (query.course) filter.course = query.course;
  if (query.batch) filter.batch = query.batch;
  if (query.section) filter.section = query.section;
  if (query.faculty) filter.faculty = query.faculty;
  if (query.dayOfWeek) filter.dayOfWeek = query.dayOfWeek;
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';

  if (scope.type === 'department') {
    if (query.department && query.department !== scope.departmentId) return emptyPaginated(query);
    filter.department = scope.departmentId;
  } else if (scope.type === 'staff') {
    filter.$or = [
      { faculty: scope.staffId },
      { department: scope.departmentId }
    ];
  } else if (scope.type === 'students') {
    filter.section = { $in: scope.sectionIds };
  }

  return listPaginated(Timetable, filter, query, {
    sort: { dayOfWeek: 1, periodNumber: 1 },
    populate: TIMETABLE_POPULATE
  });
}

export async function getMyTimetable(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  const filter = { isActive: true };
  if (query.academicYear) filter.academicYear = query.academicYear;
  if (query.dayOfWeek) filter.dayOfWeek = query.dayOfWeek;

  if (scope.type === 'staff') {
    filter.faculty = scope.staffId;
  } else if (scope.type === 'department') {
    const staff = await Staff.findOne({ user: user._id }).select('_id').lean();
    if (!staff) return emptyPaginated(query);
    filter.faculty = staff._id;
  } else if (scope.type === 'students') {
    filter.section = { $in: scope.sectionIds };
  }

  return listPaginated(Timetable, filter, query, {
    sort: { dayOfWeek: 1, periodNumber: 1 },
    populate: TIMETABLE_POPULATE
  });
}

export async function createTimetableEntry(payload, user) {
  const [section, subject, faculty] = await Promise.all([
    findOrFail(Section, payload.section, 'Section'),
    findOrFail(Subject, payload.subject, 'Subject'),
    findOrFail(Staff, payload.faculty, 'Staff')
  ]);

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (section.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only manage timetables within their assigned department', 403, 'FORBIDDEN');
    }
  }

  if (subject.course.toString() !== section.course.toString() || subject.semester !== section.semester) {
    throw new AppError('Subject course and semester must match the selected section', 400, 'VALIDATION_ERROR');
  }

  if (faculty.employmentStatus !== 'active') {
    throw new AppError('Assigned faculty member is not currently active', 400, 'VALIDATION_ERROR');
  }

  const entryPayload = {
    ...payload,
    department: section.department,
    course: section.course,
    batch: section.batch,
    semester: section.semester,
    room: (payload.room ?? section.room ?? '').trim()
  };

  if (entryPayload.isActive !== false) {
    await assertNoTimetableConflicts(entryPayload);
  }

  const created = await Timetable.create(entryPayload);
  return Timetable.findById(created._id).populate(TIMETABLE_POPULATE);
}

export async function updateTimetableEntry(id, payload, user) {
  const entry = await findOrFail(Timetable, id, 'Timetable');

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (entry.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only update timetables within their assigned department', 403, 'FORBIDDEN');
    }
  }

  const nextSectionId = payload.section || entry.section;
  const nextSubjectId = payload.subject || entry.subject;
  const nextFacultyId = payload.faculty || entry.faculty;

  const [section, subject, faculty] = await Promise.all([
    findOrFail(Section, nextSectionId, 'Section'),
    findOrFail(Subject, nextSubjectId, 'Subject'),
    findOrFail(Staff, nextFacultyId, 'Staff')
  ]);

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (section.department.toString() !== hodDeptId) {
      throw new AppError('HOD cannot move a timetable entry to another department', 403, 'FORBIDDEN');
    }
  }

  if (subject.course.toString() !== section.course.toString() || subject.semester !== section.semester) {
    throw new AppError('Subject course and semester must match the selected section', 400, 'VALIDATION_ERROR');
  }

  if (faculty.employmentStatus !== 'active') {
    throw new AppError('Assigned faculty member is not currently active', 400, 'VALIDATION_ERROR');
  }

  const merged = {
    academicYear: payload.academicYear ?? entry.academicYear,
    section: section._id,
    department: section.department,
    course: section.course,
    batch: section.batch,
    semester: section.semester,
    subject: subject._id,
    faculty: faculty._id,
    dayOfWeek: payload.dayOfWeek ?? entry.dayOfWeek,
    periodNumber: payload.periodNumber ?? entry.periodNumber,
    startTime: payload.startTime ?? entry.startTime,
    endTime: payload.endTime ?? entry.endTime,
    room: payload.room !== undefined ? payload.room.trim() : entry.room,
    isActive: payload.isActive ?? entry.isActive
  };

  if (merged.endTime <= merged.startTime) {
    throw new AppError('End time must be after start time', 400, 'VALIDATION_ERROR');
  }

  if (merged.isActive) {
    await assertNoTimetableConflicts(merged, id);
  }

  Object.assign(entry, merged);
  await entry.save();
  return Timetable.findById(entry._id).populate(TIMETABLE_POPULATE);
}

export async function deleteTimetableEntry(id, user) {
  const entry = await findOrFail(Timetable, id, 'Timetable');

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (entry.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only delete timetables within their assigned department', 403, 'FORBIDDEN');
    }
  }

  await entry.deleteOne();
}
