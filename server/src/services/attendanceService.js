import { Attendance } from '../models/attendanceModel.js';
import { Section } from '../models/sectionModel.js';
import { Subject } from '../models/subjectModel.js';
import { Student } from '../models/studentModel.js';
import { AppError } from '../utils/appError.js';
import { formatTwoDecimals } from '../utils/gradeCalculator.js';
import {
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId, getStaffProfileForUser } from '../utils/scopeUtils.js';
import { notifyAttendanceShortageForSession } from './notificationService.js';

const ATTENDANCE_POPULATE = [
  { path: 'department', select: 'name code' },
  { path: 'section', select: 'name semester' },
  { path: 'subject', select: 'name code' },
  { path: 'markedBy', select: 'name email role' },
  {
    path: 'records.student',
    select: 'rollNumber user',
    populate: { path: 'user', select: 'name email' }
  }
];

function normalizeUtcDate(inputDate) {
  const d = new Date(inputDate);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

async function assertStaffCanManageAttendance(user, section, subjectId) {
  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (section.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only manage attendance within their assigned department', 403, 'FORBIDDEN');
    }
    return;
  }

  if (user.role === 'staff') {
    const staff = await getStaffProfileForUser(user._id);
    if (!staff) {
      throw new AppError('Staff profile is not configured for this account', 403, 'FORBIDDEN');
    }
    const isAssignedSubject = (staff.assignedSubjects || []).some(
      (id) => id.toString() === subjectId.toString()
    );
    const isClassAdvisor = section.classAdvisor?.toString() === staff._id.toString();
    if (!isAssignedSubject && !isClassAdvisor) {
      throw new AppError('Staff can only mark attendance for assigned subjects or advised sections', 403, 'FORBIDDEN');
    }
  }
}

async function validateSectionStudents(sectionId, records) {
  const seen = new Set();
  const studentIds = [];
  for (const r of records) {
    if (seen.has(r.student)) {
      throw new AppError('Duplicate student in attendance records', 400, 'VALIDATION_ERROR');
    }
    seen.add(r.student);
    studentIds.push(r.student);
  }

  const matched = await Student.countDocuments({
    _id: { $in: studentIds },
    section: sectionId
  });
  if (matched !== studentIds.length) {
    throw new AppError('All students must belong to the selected section', 400, 'VALIDATION_ERROR');
  }
}

export async function listAttendance(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  const filter = {};
  if (query.department) filter.department = query.department;
  if (query.section) filter.section = query.section;
  if (query.subject) filter.subject = query.subject;
  if (query.isLocked !== undefined) filter.isLocked = query.isLocked === 'true';

  if (query.date) {
    filter.date = normalizeUtcDate(query.date);
  } else if (query.fromDate || query.toDate) {
    filter.date = {};
    if (query.fromDate) filter.date.$gte = normalizeUtcDate(query.fromDate);
    if (query.toDate) filter.date.$lte = normalizeUtcDate(query.toDate);
  }

  if (scope.type === 'department') {
    if (query.department && query.department !== scope.departmentId) return emptyPaginated(query);
    filter.department = scope.departmentId;
  } else if (scope.type === 'staff') {
    const staffOr = [];
    if (scope.assignedSubjectIds.length > 0) {
      staffOr.push({ subject: { $in: scope.assignedSubjectIds } });
    }
    if (scope.advisedSectionIds.length > 0) {
      staffOr.push({ section: { $in: scope.advisedSectionIds } });
    }
    if (staffOr.length === 0) return emptyPaginated(query);
    filter.$or = staffOr;
  } else if (scope.type === 'students') {
    filter['records.student'] = { $in: scope.studentIds };
  }

  const result = await listPaginated(Attendance, filter, query, {
    sort: { date: -1, periodNumber: 1 },
    populate: ATTENDANCE_POPULATE
  });

  if (scope.type === 'students') {
    const allowed = new Set(scope.studentIds);
    result.items = result.items.map((session) => ({
      ...session,
      records: (session.records || []).filter((r) => {
        const sid = r.student?._id?.toString() || r.student?.toString();
        return allowed.has(sid);
      })
    }));
  }

  return result;
}

export async function createAttendance(payload, user) {
  const [section, subject] = await Promise.all([
    findOrFail(Section, payload.section, 'Section'),
    findOrFail(Subject, payload.subject, 'Subject')
  ]);

  await assertStaffCanManageAttendance(user, section, subject._id);

  if (subject.course.toString() !== section.course.toString() || subject.semester !== section.semester) {
    throw new AppError('Subject course and semester must match the selected section', 400, 'VALIDATION_ERROR');
  }

  await validateSectionStudents(section._id, payload.records);

  const normalizedDate = normalizeUtcDate(payload.date);

  try {
    const created = await Attendance.create({
      date: normalizedDate,
      department: section.department,
      course: section.course,
      batch: section.batch,
      section: section._id,
      subject: subject._id,
      periodNumber: payload.periodNumber,
      markedBy: user._id,
      records: payload.records
    });

    const saved = await Attendance.findById(created._id).populate(ATTENDANCE_POPULATE);
    await notifyAttendanceShortageForSession({
      attendanceDoc: saved || created,
      records: payload.records
    });
    return saved;
  } catch (error) {
    rethrowDuplicateError(error, 'Attendance has already been recorded for this section, subject, date, and period');
  }
}

export async function updateAttendance(id, payload, user) {
  const attendance = await findOrFail(Attendance, id, 'Attendance');

  if (attendance.isLocked) {
    throw new AppError('Attendance session is locked and cannot be edited', 409, 'ATTENDANCE_LOCKED');
  }

  const section = await findOrFail(Section, attendance.section, 'Section');
  await assertStaffCanManageAttendance(user, section, attendance.subject);
  await validateSectionStudents(attendance.section, payload.records);

  attendance.records = payload.records;
  await attendance.save();

  const saved = await Attendance.findById(attendance._id).populate(ATTENDANCE_POPULATE);
  await notifyAttendanceShortageForSession({
    attendanceDoc: saved || attendance,
    records: payload.records
  });
  return saved;
}

export async function setAttendanceLock(id, isLocked, user) {
  const attendance = await findOrFail(Attendance, id, 'Attendance');
  attendance.isLocked = isLocked;
  attendance.lockedBy = isLocked ? user._id : null;
  attendance.lockedAt = isLocked ? new Date() : null;
  await attendance.save();

  return Attendance.findById(attendance._id).populate(ATTENDANCE_POPULATE);
}

export function computeAttendanceStats(counts) {
  const attendedSessions = counts.present + counts.late;
  const countedSessions = counts.present + counts.late + counts.absent;
  const totalSessions = countedSessions + counts.excused;

  const attendancePercentage =
    countedSessions > 0 ? (attendedSessions / countedSessions) * 100 : null;
  const hasShortage = countedSessions > 0 && attendancePercentage < 75;

  return {
    totalSessions,
    present: counts.present,
    late: counts.late,
    absent: counts.absent,
    excused: counts.excused,
    attendedSessions,
    countedSessions,
    attendancePercentage,
    displayAttendancePercentage: formatTwoDecimals(attendancePercentage),
    hasShortage
  };
}

export async function getAttendanceSummary(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') {
    return { students: [] };
  }

  if (query.student && scope.type === 'students' && !scope.studentIds.includes(query.student)) {
    throw new AppError('You do not have permission to view attendance for this student', 403, 'FORBIDDEN');
  }

  const filter = {};
  if (query.section) filter.section = query.section;
  if (query.subject) filter.subject = query.subject;
  if (query.fromDate || query.toDate) {
    filter.date = {};
    if (query.fromDate) filter.date.$gte = normalizeUtcDate(query.fromDate);
    if (query.toDate) filter.date.$lte = normalizeUtcDate(query.toDate);
  }

  if (scope.type === 'department') {
    filter.department = scope.departmentId;
  } else if (scope.type === 'staff') {
    const staffOr = [];
    if (scope.assignedSubjectIds.length > 0) staffOr.push({ subject: { $in: scope.assignedSubjectIds } });
    if (scope.advisedSectionIds.length > 0) staffOr.push({ section: { $in: scope.advisedSectionIds } });
    if (staffOr.length === 0) return { students: [] };
    filter.$or = staffOr;
  } else if (scope.type === 'students') {
    filter['records.student'] = query.student || { $in: scope.studentIds };
  } else if (query.student) {
    filter['records.student'] = query.student;
  }

  const sessions = await Attendance.find(filter)
    .populate('subject', 'name code')
    .populate({
      path: 'records.student',
      select: 'rollNumber user',
      populate: { path: 'user', select: 'name email' }
    })
    .lean();

  const allowedStudentIds =
    scope.type === 'students' ? new Set(scope.studentIds) : null;
  const studentFilterId = query.student || null;

  const byStudent = new Map();

  for (const session of sessions) {
    const subjectId = session.subject?._id?.toString() || session.subject?.toString();
    const subjectMeta = session.subject?.code
      ? { id: subjectId, name: session.subject.name, code: session.subject.code }
      : { id: subjectId };

    for (const rec of session.records || []) {
      const sid = rec.student?._id?.toString() || rec.student?.toString();
      if (!sid) continue;
      if (allowedStudentIds && !allowedStudentIds.has(sid)) continue;
      if (studentFilterId && sid !== studentFilterId) continue;

      if (!byStudent.has(sid)) {
        const studentInfo = rec.student?.rollNumber || rec.student?.user?.name
          ? {
              _id: sid,
              rollNumber: rec.student.rollNumber || '',
              name: rec.student.user?.name || ''
            }
          : null;
        byStudent.set(sid, {
          student: sid,
          studentInfo,
          overallCounts: { present: 0, late: 0, absent: 0, excused: 0 },
          subjects: new Map()
        });
      }

      const bucket = byStudent.get(sid);
      bucket.overallCounts[rec.status] += 1;

      if (!bucket.subjects.has(subjectId)) {
        bucket.subjects.set(subjectId, {
          subject: subjectMeta,
          counts: { present: 0, late: 0, absent: 0, excused: 0 }
        });
      }
      bucket.subjects.get(subjectId).counts[rec.status] += 1;
    }
  }

  const summaries = [];
  for (const entry of byStudent.values()) {
    const subjectSummaries = [];
    for (const subEntry of entry.subjects.values()) {
      subjectSummaries.push({
        subject: subEntry.subject,
        ...computeAttendanceStats(subEntry.counts)
      });
    }

    summaries.push({
      student: entry.student,
      studentInfo: entry.studentInfo || null,
      overall: computeAttendanceStats(entry.overallCounts),
      subjects: subjectSummaries
    });
  }

  return { students: summaries };
}
