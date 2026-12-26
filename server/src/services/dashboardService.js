import mongoose from 'mongoose';
import { AcademicEvent } from '../models/academicEventModel.js';
import { Attendance } from '../models/attendanceModel.js';
import { AuditLog } from '../models/auditLogModel.js';
import { Batch } from '../models/batchModel.js';
import { Course } from '../models/courseModel.js';
import { Department } from '../models/departmentModel.js';
import { Examination } from '../models/examinationModel.js';
import { FeeInvoice } from '../models/feeInvoiceModel.js';
import { Notification } from '../models/notificationModel.js';
import { Parent } from '../models/parentModel.js';
import { Result } from '../models/resultModel.js';
import { Section } from '../models/sectionModel.js';
import { Staff } from '../models/staffModel.js';
import { Student } from '../models/studentModel.js';
import { Subject } from '../models/subjectModel.js';
import { Timetable } from '../models/timetableModel.js';
import { User, USER_ROLES } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import { getAcademicScope, getStaffProfileForUser } from '../utils/scopeUtils.js';
import { getAttendanceSummary } from './attendanceService.js';
import { getFeeSummary } from './feeService.js';

function isModelAvailable(Model, method = 'find') {
  return mongoose.connection.readyState === 1 || Model[method] !== mongoose.Model[method];
}

async function safeModelCall(Model, method, fallback, fn) {
  if (!isModelAvailable(Model, method)) {
    return fallback;
  }
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function toObjectId(value) {
  if (!value) return null;
  if (value instanceof mongoose.Types.ObjectId) return value;
  return mongoose.Types.ObjectId.isValid(String(value))
    ? new mongoose.Types.ObjectId(String(value))
    : value;
}

function roundTwo(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

async function aggregateAttendanceOverview(departmentId = null) {
  const rows = await safeModelCall(Attendance, 'aggregate', [], async () => {
    const pipeline = [];
    if (departmentId) {
      pipeline.push({ $match: { department: toObjectId(departmentId) } });
    }
    pipeline.push(
      { $unwind: '$records' },
      {
        $group: {
          _id: '$records.status',
          count: { $sum: 1 }
        }
      }
    );
    return Attendance.aggregate(pipeline);
  });

  const counts = { present: 0, late: 0, absent: 0, excused: 0 };
  for (const row of rows || []) {
    if (row?._id && Object.prototype.hasOwnProperty.call(counts, row._id)) {
      counts[row._id] = Number(row.count || 0);
    }
  }

  const attended = counts.present + counts.late;
  const counted = counts.present + counts.late + counts.absent;
  const attendancePercentage = counted > 0 ? roundTwo((attended / counted) * 100) : null;

  return {
    ...counts,
    attendedSessions: attended,
    countedSessions: counted,
    attendancePercentage,
    displayPercentage: attendancePercentage !== null ? `${attendancePercentage.toFixed(2)}%` : '—'
  };
}

async function aggregatePublishedResultStats(departmentId = null) {
  const rows = await safeModelCall(Result, 'aggregate', [], async () => {
    const match = { isPublished: true };
    if (departmentId) {
      match.department = toObjectId(departmentId);
    }
    return Result.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$overallStatus',
          count: { $sum: 1 }
        }
      }
    ]);
  });

  const summary = { totalPublished: 0, pass: 0, fail: 0, incomplete: 0 };
  for (const row of rows || []) {
    const cnt = Number(row?.count || 0);
    summary.totalPublished += cnt;
    if (row?._id && Object.prototype.hasOwnProperty.call(summary, row._id)) {
      summary[row._id] = cnt;
    }
  }
  return summary;
}

async function fetchSafeFeeSummary(query, user) {
  if (!isModelAvailable(FeeInvoice, 'find')) {
    return {
      totalInvoices: 0,
      issuedCount: 0,
      overdueCount: 0,
      waivedCount: 0,
      cancelledCount: 0,
      totalGrossAmount: 0,
      totalWaiverAmount: 0,
      totalOutstandingDues: 0,
      totalOverdueDues: 0
    };
  }
  try {
    return await getFeeSummary(query, user);
  } catch {
    return {
      totalInvoices: 0,
      issuedCount: 0,
      overdueCount: 0,
      waivedCount: 0,
      cancelledCount: 0,
      totalGrossAmount: 0,
      totalWaiverAmount: 0,
      totalOutstandingDues: 0,
      totalOverdueDues: 0
    };
  }
}

async function fetchRecentAuditEntries(filter = {}, limit = 6) {
  return safeModelCall(AuditLog, 'find', [], async () => {
    const docs = await AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('action entityType entityId summary actorRole status createdAt')
      .lean();
    return docs.map((d) => ({
      _id: d._id?.toString(),
      action: d.action,
      entityType: d.entityType,
      summary: d.summary,
      actorRole: d.actorRole,
      status: d.status,
      createdAt: d.createdAt
    }));
  });
}

async function fetchRecentNotificationsForUser(userId, limit = 5) {
  return safeModelCall(Notification, 'find', [], async () => {
    const docs = await Notification.find({ recipient: userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('type title message targetRoute isRead createdAt')
      .lean();
    return docs.map((n) => ({
      _id: n._id?.toString(),
      type: n.type,
      title: n.title,
      message: n.message,
      targetRoute: n.targetRoute || '',
      isRead: Boolean(n.isRead),
      createdAt: n.createdAt
    }));
  });
}

async function buildSuperAdminDashboard() {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    activeUsers,
    departments,
    audit7dCount,
    roleDistributionRaw,
    recentSystemAudit,
    recentAdminActivity
  ] = await Promise.all([
    safeModelCall(User, 'countDocuments', 0, () => User.countDocuments({})),
    safeModelCall(User, 'countDocuments', 0, () => User.countDocuments({ isActive: true })),
    safeModelCall(Department, 'countDocuments', 0, () => Department.countDocuments({ isActive: true })),
    safeModelCall(AuditLog, 'countDocuments', 0, () => AuditLog.countDocuments({ createdAt: { $gte: sevenDaysAgo } })),
    safeModelCall(User, 'aggregate', [], () =>
      User.aggregate([
        {
          $group: {
            _id: '$role',
            total: { $sum: 1 },
            active: { $sum: { $cond: ['$isActive', 1, 0] } }
          }
        },
        { $sort: { total: -1 } }
      ])
    ),
    fetchRecentAuditEntries({}, 8),
    fetchRecentAuditEntries(
      { action: { $regex: '^(user\\.|parent\\.|result\\.publish|fee\\.|file\\.)' } },
      6
    )
  ]);

  const roleDistribution = (roleDistributionRaw || []).map((row) => ({
    role: row._id,
    total: Number(row.total || 0),
    active: Number(row.active || 0)
  }));

  return {
    role: 'super_admin',
    metrics: [
      { label: 'Total users', value: totalUsers },
      { label: 'Active users', value: activeUsers },
      { label: 'Departments', value: departments },
      { label: 'Audit events (7d)', value: audit7dCount }
    ],
    details: {
      userStats: {
        totalUsers,
        activeUsers,
        inactiveUsers: Math.max(0, totalUsers - activeUsers)
      },
      roleDistribution,
      recentSystemAudit,
      recentAdminActivity
    }
  };
}

async function buildAdminDashboard(user) {
  const [
    departments,
    activeUsers,
    students,
    staff,
    parents,
    courses,
    batches,
    sections,
    subjects,
    pendingMappingsAgg,
    recentUserActivity,
    feeSummary,
    recentNotifications
  ] = await Promise.all([
    safeModelCall(Department, 'countDocuments', 0, () => Department.countDocuments({ isActive: true })),
    safeModelCall(User, 'countDocuments', 0, () => User.countDocuments({ isActive: true })),
    safeModelCall(Student, 'countDocuments', 0, () => Student.countDocuments({ academicStatus: 'active' })),
    safeModelCall(Staff, 'countDocuments', 0, () => Staff.countDocuments({ employmentStatus: 'active' })),
    safeModelCall(Parent, 'countDocuments', 0, () => Parent.countDocuments({})),
    safeModelCall(Course, 'countDocuments', 0, () => Course.countDocuments({ isActive: true })),
    safeModelCall(Batch, 'countDocuments', 0, () => Batch.countDocuments({ isActive: true })),
    safeModelCall(Section, 'countDocuments', 0, () => Section.countDocuments({ isActive: true })),
    safeModelCall(Subject, 'countDocuments', 0, () => Subject.countDocuments({ isActive: true })),
    safeModelCall(Parent, 'aggregate', [], () =>
      Parent.aggregate([
        { $unwind: '$linkedStudents' },
        { $match: { 'linkedStudents.verificationStatus': 'pending' } },
        { $count: 'count' }
      ])
    ),
    fetchRecentAuditEntries({ action: { $regex: '^user\\.' } }, 6),
    fetchSafeFeeSummary({}, user),
    fetchRecentNotificationsForUser(user._id, 5)
  ]);

  const pendingParentVerifications = Number(pendingMappingsAgg?.[0]?.count || 0);

  return {
    role: 'admin',
    metrics: [
      { label: 'Departments', value: departments },
      { label: 'Active users', value: activeUsers },
      { label: 'Students', value: students },
      { label: 'Faculty & staff', value: staff }
    ],
    details: {
      peopleCounts: { students, staff, parents },
      academicStructure: { departments, courses, batches, sections, subjects },
      operationalAlerts: {
        pendingParentVerifications,
        overdueInvoices: feeSummary.overdueCount
      },
      recentUserActivity,
      feeSummary,
      recentNotifications
    }
  };
}

async function buildHodDashboard(user) {
  const staffProfile = await getStaffProfileForUser(user._id);
  if (!staffProfile?.department) {
    return {
      role: 'hod',
      metrics: [
        { label: 'Department students', value: 0 },
        { label: 'Department faculty', value: 0 },
        { label: 'Attendance sessions', value: 0 },
        { label: 'Department exams', value: 0 }
      ],
      details: {
        unlinked: true,
        department: null,
        academicOverview: { students: 0, faculty: 0, subjects: 0, sections: 0 },
        attendanceOverview: { present: 0, late: 0, absent: 0, excused: 0, attendancePercentage: null, displayPercentage: '—' },
        examinationOverview: { totalExams: 0, publishedExams: 0 },
        resultSummary: { totalPublished: 0, pass: 0, fail: 0, incomplete: 0 }
      }
    };
  }

  const deptId = staffProfile.department;
  const deptFilter = { department: deptId };

  const [
    departmentDoc,
    students,
    staff,
    sessions,
    exams,
    publishedExams,
    subjects,
    sections,
    attendanceOverview,
    resultSummary
  ] = await Promise.all([
    safeModelCall(Department, 'findById', null, () =>
      Department.findById(deptId).select('name code').lean()
    ),
    safeModelCall(Student, 'countDocuments', 0, () => Student.countDocuments({ ...deptFilter, academicStatus: 'active' })),
    safeModelCall(Staff, 'countDocuments', 0, () => Staff.countDocuments({ ...deptFilter, employmentStatus: 'active' })),
    safeModelCall(Attendance, 'countDocuments', 0, () => Attendance.countDocuments(deptFilter)),
    safeModelCall(Examination, 'countDocuments', 0, () => Examination.countDocuments(deptFilter)),
    safeModelCall(Examination, 'countDocuments', 0, () =>
      Examination.countDocuments({ ...deptFilter, status: 'published' })
    ),
    safeModelCall(Subject, 'countDocuments', 0, () => Subject.countDocuments({ ...deptFilter, isActive: true })),
    safeModelCall(Section, 'countDocuments', 0, () => Section.countDocuments({ ...deptFilter, isActive: true })),
    aggregateAttendanceOverview(deptId),
    aggregatePublishedResultStats(deptId)
  ]);

  return {
    role: 'hod',
    metrics: [
      { label: 'Department students', value: students },
      { label: 'Department faculty', value: staff },
      { label: 'Attendance sessions', value: sessions },
      { label: 'Department exams', value: exams }
    ],
    details: {
      unlinked: false,
      department: departmentDoc ? { _id: departmentDoc._id?.toString(), name: departmentDoc.name, code: departmentDoc.code } : null,
      academicOverview: { students, faculty: staff, subjects, sections },
      attendanceOverview,
      examinationOverview: {
        totalExams: exams,
        publishedExams,
        unpublishedExams: Math.max(0, exams - publishedExams)
      },
      resultSummary
    }
  };
}

async function buildStaffDashboard(user, scope) {
  if (scope.type !== 'staff') {
    return {
      role: 'staff',
      metrics: [
        { label: 'Assigned subjects', value: 0 },
        { label: 'Weekly classes', value: 0 },
        { label: 'Attendance marked', value: 0 },
        { label: 'Advised sections', value: 0 }
      ],
      details: {
        unlinked: true,
        assignedSubjects: [],
        authorizedSections: [],
        studentCount: 0,
        attendanceWorkload: { weeklyClasses: 0, sessionsMarked: 0 },
        marksWorkload: { pendingExamsCount: 0, pendingExams: [] },
        recentNotifications: []
      }
    };
  }

  const [
    weeklyClasses,
    markedSessions,
    taughtSectionRows,
    assignedSubjects,
    pendingExamsRaw,
    recentNotifications
  ] = await Promise.all([
    safeModelCall(Timetable, 'countDocuments', 0, () =>
      Timetable.countDocuments({ faculty: scope.staffId, isActive: true })
    ),
    safeModelCall(Attendance, 'countDocuments', 0, () => Attendance.countDocuments({ markedBy: user._id })),
    safeModelCall(Timetable, 'find', [], () =>
      Timetable.find({
        faculty: scope.staffId,
        isActive: true,
        ...(scope.assignedSubjectIds.length ? { subject: { $in: scope.assignedSubjectIds } } : {})
      })
        .select('section')
        .lean()
    ),
    scope.assignedSubjectIds.length > 0
      ? safeModelCall(Subject, 'find', [], () =>
          Subject.find({ _id: { $in: scope.assignedSubjectIds } })
            .select('code name semester type')
            .lean()
        )
      : Promise.resolve([]),
    scope.assignedSubjectIds.length > 0
      ? safeModelCall(Examination, 'find', [], () =>
          Examination.find({
            status: { $ne: 'published' },
            'schedules.subject': { $in: scope.assignedSubjectIds }
          })
            .sort({ startDate: 1 })
            .limit(6)
            .select('name code examType status startDate endDate')
            .lean()
        )
      : Promise.resolve([]),
    fetchRecentNotificationsForUser(user._id, 5)
  ]);

  const allowedSectionIds = [...new Set([
    ...(scope.advisedSectionIds || []),
    ...(taughtSectionRows || []).map((r) => r.section?.toString()).filter(Boolean)
  ])];

  const [authorizedSections, studentCount] = await Promise.all([
    allowedSectionIds.length > 0
      ? safeModelCall(Section, 'find', [], () =>
          Section.find({ _id: { $in: allowedSectionIds } })
            .select('name semester room course batch')
            .populate('course', 'code name')
            .populate('batch', 'name')
            .lean()
        )
      : Promise.resolve([]),
    allowedSectionIds.length > 0
      ? safeModelCall(Student, 'countDocuments', 0, () =>
          Student.countDocuments({ section: { $in: allowedSectionIds }, academicStatus: 'active' })
        )
      : Promise.resolve(0)
  ]);

  const advisedSet = new Set(scope.advisedSectionIds || []);

  return {
    role: 'staff',
    metrics: [
      { label: 'Assigned subjects', value: scope.assignedSubjectIds.length },
      { label: 'Weekly classes', value: weeklyClasses },
      { label: 'Attendance marked', value: markedSessions },
      { label: 'Advised sections', value: scope.advisedSectionIds.length }
    ],
    details: {
      unlinked: false,
      assignedSubjects: (assignedSubjects || []).map((s) => ({
        _id: s._id?.toString(),
        code: s.code,
        name: s.name,
        semester: s.semester,
        type: s.type
      })),
      authorizedSections: (authorizedSections || []).map((sec) => ({
        _id: sec._id?.toString(),
        name: sec.name,
        semester: sec.semester,
        courseCode: sec.course?.code || '',
        batchName: sec.batch?.name || '',
        isAdvisor: advisedSet.has(sec._id?.toString())
      })),
      studentCount,
      attendanceWorkload: {
        weeklyClasses,
        sessionsMarked: markedSessions
      },
      marksWorkload: {
        pendingExamsCount: (pendingExamsRaw || []).length,
        pendingExams: (pendingExamsRaw || []).map((ex) => ({
          _id: ex._id?.toString(),
          name: ex.name,
          code: ex.code,
          examType: ex.examType,
          status: ex.status,
          startDate: ex.startDate
        }))
      },
      recentNotifications
    }
  };
}

async function buildStudentOrParentDashboard(user, scope) {
  const isParent = user.role === 'parent';
  if (scope.type !== 'students') {
    const emptyNotifications = await fetchRecentNotificationsForUser(user._id, 5);
    return {
      role: user.role,
      metrics: [
        { label: 'Linked students', value: 0 },
        { label: 'Attendance', value: '—' },
        { label: 'Weekly classes', value: 0 },
        { label: 'Published results', value: 0 }
      ],
      details: {
        ...(isParent ? { children: [] } : {}),
        upcomingExaminations: [],
        publishedResults: [],
        feeSummary: { totalInvoices: 0, overdueCount: 0, totalOutstandingDues: 0, totalOverdueDues: 0 },
        recentNotifications: emptyNotifications
      }
    };
  }

  const [
    attendanceSummary,
    weeklyClasses,
    publishedResultsCount,
    studentDocs,
    upcomingExamsRaw,
    publishedResultsRaw,
    invoicesRaw,
    feeSummary,
    recentNotifications
  ] = await Promise.all([
    getAttendanceSummary({}, user),
    safeModelCall(Timetable, 'countDocuments', 0, () =>
      Timetable.countDocuments({ section: { $in: scope.sectionIds }, isActive: true })
    ),
    safeModelCall(Result, 'countDocuments', 0, () =>
      Result.countDocuments({ student: { $in: scope.studentIds }, isPublished: true })
    ),
    safeModelCall(Student, 'find', [], () =>
      Student.find({ _id: { $in: scope.studentIds } })
        .select('rollNumber currentSemester department course batch section user')
        .populate('user', 'name')
        .populate('department', 'name code')
        .populate('course', 'name code')
        .populate('section', 'name semester')
        .lean()
    ),
    safeModelCall(Examination, 'find', [], () =>
      Examination.find({
        batch: { $in: scope.batchIds },
        status: { $in: ['scheduled', 'ongoing', 'completed'] }
      })
        .sort({ startDate: 1 })
        .limit(10)
        .select('name code examType batch semester status startDate endDate')
        .lean()
    ),
    safeModelCall(Result, 'find', [], () =>
      Result.find({ student: { $in: scope.studentIds }, isPublished: true })
        .sort({ publishedAt: -1 })
        .limit(20)
        .populate('examination', 'name code examType semester')
        .select('student examination sgpa overallStatus totalCredits earnedCredits publishedAt')
        .lean()
    ),
    safeModelCall(FeeInvoice, 'find', [], () =>
      FeeInvoice.find({ student: { $in: scope.studentIds }, status: { $ne: 'cancelled' } })
        .select('student invoiceNumber outstandingAmount dueDate status')
        .lean()
    ),
    fetchSafeFeeSummary({}, user),
    fetchRecentNotificationsForUser(user._id, 5)
  ]);

  const studentSummaries = attendanceSummary.students || [];
  const totalAttended = studentSummaries.reduce(
    (sum, entry) => sum + (entry.overall?.attendedSessions || 0),
    0
  );
  const totalCounted = studentSummaries.reduce(
    (sum, entry) => sum + (entry.overall?.countedSessions || 0),
    0
  );
  const aggregatedPct =
    totalCounted > 0 ? Math.round((totalAttended / totalCounted) * 10000) / 100 : null;

  const attendanceByStudent = new Map(studentSummaries.map((s) => [s.student, s]));
  const cutoff = new Date();
  cutoff.setUTCHours(0, 0, 0, 0);

  const publishedResults = (publishedResultsRaw || []).map((r) => ({
    _id: r._id?.toString(),
    studentId: r.student?.toString(),
    examinationName: r.examination?.name || '',
    examinationCode: r.examination?.code || '',
    semester: r.examination?.semester || null,
    sgpa: r.sgpa,
    overallStatus: r.overallStatus,
    publishedAt: r.publishedAt
  }));

  const upcomingExaminations = (upcomingExamsRaw || []).map((ex) => ({
    _id: ex._id?.toString(),
    name: ex.name,
    code: ex.code,
    examType: ex.examType,
    batchId: ex.batch?.toString(),
    semester: ex.semester,
    status: ex.status,
    startDate: ex.startDate,
    endDate: ex.endDate
  }));

  const childrenAttendance = isParent
    ? studentSummaries.map((entry) => ({
        student: entry.student,
        studentInfo: entry.studentInfo || null,
        attendancePercentage: entry.overall?.displayAttendancePercentage ?? null,
        hasShortage: Boolean(entry.overall?.hasShortage)
      }))
    : undefined;

  const children = isParent
    ? (studentDocs || []).map((stu) => {
        const sid = stu._id.toString();
        const bid = stu.batch?.toString();
        const att = attendanceByStudent.get(sid);
        const childResults = publishedResults.filter((r) => r.studentId === sid);
        const childExams = upcomingExaminations.filter((ex) => !bid || ex.batchId === bid);
        const childInvoices = (invoicesRaw || []).filter((inv) => inv.student?.toString() === sid);

        const childFeeDues = childInvoices.reduce(
          (acc, inv) => {
            acc.totalInvoices += 1;
            const out = Number(inv.outstandingAmount || 0);
            acc.totalOutstandingDues = roundTwo(acc.totalOutstandingDues + out);
            const isOverdue =
              inv.status === 'overdue' ||
              (inv.status === 'issued' && out > 0 && new Date(inv.dueDate) < cutoff);
            if (isOverdue) {
              acc.overdueCount += 1;
              acc.totalOverdueDues = roundTwo(acc.totalOverdueDues + out);
            }
            return acc;
          },
          { totalInvoices: 0, overdueCount: 0, totalOutstandingDues: 0, totalOverdueDues: 0 }
        );

        return {
          studentId: sid,
          name: stu.user?.name || stu.rollNumber,
          rollNumber: stu.rollNumber,
          departmentCode: stu.department?.code || '',
          courseCode: stu.course?.code || '',
          sectionName: stu.section?.name || '',
          currentSemester: stu.currentSemester,
          attendance: {
            displayAttendancePercentage: att?.overall?.displayAttendancePercentage ?? null,
            attendedSessions: att?.overall?.attendedSessions ?? 0,
            countedSessions: att?.overall?.countedSessions ?? 0,
            hasShortage: Boolean(att?.overall?.hasShortage)
          },
          publishedResults: childResults,
          upcomingExaminations: childExams,
          feeDues: childFeeDues
        };
      })
    : undefined;

  return {
    role: user.role,
    metrics: [
      { label: isParent ? 'Verified students' : 'Active enrollments', value: scope.studentIds.length },
      { label: 'Attendance', value: aggregatedPct !== null ? `${aggregatedPct.toFixed(2)}%` : '—' },
      { label: 'Weekly classes', value: weeklyClasses },
      { label: 'Published results', value: publishedResultsCount }
    ],
    ...(childrenAttendance ? { childrenAttendance } : {}),
    details: {
      ...(isParent
        ? { children }
        : {
            attendanceOverview: studentSummaries[0]?.overall || null,
            subjectAttendance: studentSummaries[0]?.subjects || []
          }),
      upcomingExaminations,
      publishedResults,
      feeSummary,
      recentNotifications
    }
  };
}

export async function getDashboardSummary(user) {
  if (!user || !USER_ROLES.includes(user.role)) {
    throw new AppError('This account role is not authorized for CampusCore dashboards', 403, 'ROLE_DISCONTINUED');
  }
  if (user.role === 'hod') {
    return buildHodDashboard(user);
  }
  if (user.role === 'super_admin') {
    return buildSuperAdminDashboard();
  }
  if (user.role === 'admin') {
    return buildAdminDashboard(user);
  }

  const scope = await getAcademicScope(user);
  if (user.role === 'staff') {
    return buildStaffDashboard(user, scope);
  }
  if (user.role === 'student' || user.role === 'parent') {
    return buildStudentOrParentDashboard(user, scope);
  }

  return { role: user.role, metrics: [], details: {} };
}

function resolveRangeStartDate(range) {
  const dayMap = { '7d': 7, '30d': 30, '90d': 90 };
  const days = dayMap[range];
  if (!days) return null;
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - (days - 1));
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

export async function getSuperAdminAnalytics({ range = '30d' } = {}) {
  const startDate = resolveRangeStartDate(range);
  const dateFilter = startDate ? { createdAt: { $gte: startDate } } : {};

  const [
    baselineUsersBeforeRange,
    userGrowthRaw,
    roleDistributionRaw,
    activeStatusRaw,
    departmentsRaw,
    departmentStudentAgg,
    recentRegistrationsRaw,
    auditTrendsRaw
  ] = await Promise.all([
    startDate
      ? safeModelCall(User, 'countDocuments', 0, () =>
          User.countDocuments({ createdAt: { $lt: startDate } })
        )
      : Promise.resolve(0),
    safeModelCall(User, 'aggregate', [], () =>
      User.aggregate([
        ...(startDate ? [{ $match: dateFilter }] : []),
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            count: { $sum: 1 }
          }
        },
        { $sort: { _id: 1 } },
        { $limit: 120 }
      ])
    ),
    safeModelCall(User, 'aggregate', [], () =>
      User.aggregate([
        ...(startDate ? [{ $match: dateFilter }] : []),
        {
          $group: {
            _id: '$role',
            total: { $sum: 1 },
            active: { $sum: { $cond: ['$isActive', 1, 0] } }
          }
        },
        { $sort: { total: -1 } }
      ])
    ),
    safeModelCall(User, 'aggregate', [], () =>
      User.aggregate([
        ...(startDate ? [{ $match: dateFilter }] : []),
        {
          $group: {
            _id: '$isActive',
            count: { $sum: 1 }
          }
        }
      ])
    ),
    safeModelCall(Department, 'find', [], () =>
      Department.find({ isActive: true }).select('name code').sort({ code: 1 }).lean()
    ),
    safeModelCall(Student, 'aggregate', [], () =>
      Student.aggregate([
        {
          $match: {
            academicStatus: 'active',
            ...(startDate ? dateFilter : {})
          }
        },
        {
          $group: {
            _id: '$department',
            count: { $sum: 1 }
          }
        }
      ])
    ),
    safeModelCall(User, 'find', [], () =>
      User.find(dateFilter)
        .sort({ createdAt: -1 })
        .limit(8)
        .select('name role isActive createdAt')
        .lean()
    ),
    safeModelCall(AuditLog, 'aggregate', [], () =>
      AuditLog.aggregate([
        ...(startDate ? [{ $match: dateFilter }] : []),
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            total: { $sum: 1 },
            success: { $sum: { $cond: [{ $eq: ['$status', 'success'] }, 1, 0] } },
            failure: { $sum: { $cond: [{ $eq: ['$status', 'failure'] }, 1, 0] } }
          }
        },
        { $sort: { _id: 1 } },
        { $limit: 120 }
      ])
    )
  ]);

  let runningTotal = Number(baselineUsersBeforeRange || 0);
  const userGrowth = (userGrowthRaw || []).map((row) => {
    const count = Number(row.count || 0);
    runningTotal += count;
    return {
      date: row._id,
      count,
      cumulativeTotal: runningTotal
    };
  });

  const roleDistribution = (roleDistributionRaw || []).map((row) => ({
    role: row._id,
    total: Number(row.total || 0),
    active: Number(row.active || 0)
  }));

  let activeCount = 0;
  let inactiveCount = 0;
  for (const row of activeStatusRaw || []) {
    if (row._id === true) activeCount += Number(row.count || 0);
    else inactiveCount += Number(row.count || 0);
  }
  const activeVsInactive = {
    active: activeCount,
    inactive: inactiveCount,
    total: activeCount + inactiveCount
  };

  const deptCountById = new Map();
  for (const row of departmentStudentAgg || []) {
    const key = row._id ? String(row._id) : 'UNASSIGNED';
    deptCountById.set(key, (deptCountById.get(key) || 0) + Number(row.count || 0));
  }

  const departmentStudents = (departmentsRaw || []).map((dept) => {
    const idStr = dept._id?.toString();
    const count = deptCountById.get(idStr) || 0;
    deptCountById.delete(idStr);
    return {
      departmentId: idStr,
      code: dept.code,
      name: dept.name,
      studentCount: count
    };
  });

  // Include students whose department reference is missing or deactivated
  for (const [orphanKey, orphanCount] of deptCountById.entries()) {
    if (orphanCount > 0) {
      departmentStudents.push({
        departmentId: orphanKey,
        code: orphanKey === 'UNASSIGNED' ? 'UNASSIGNED' : 'OTHER',
        name: orphanKey === 'UNASSIGNED' ? 'Unassigned Department' : 'Other / Archived Department',
        studentCount: orphanCount
      });
    }
  }
  departmentStudents.sort((a, b) => b.studentCount - a.studentCount || a.code.localeCompare(b.code));

  const recentRegistrations = (recentRegistrationsRaw || []).map((u) => ({
    id: u._id?.toString(),
    name: u.name,
    role: u.role,
    isActive: Boolean(u.isActive),
    createdAt: u.createdAt
  }));

  const auditTrends = (auditTrendsRaw || []).map((row) => ({
    date: row._id,
    total: Number(row.total || 0),
    success: Number(row.success || 0),
    failure: Number(row.failure || 0)
  }));

  return {
    range,
    startDate,
    userGrowth,
    roleDistribution,
    departmentStudents,
    activeVsInactive,
    recentRegistrations,
    auditTrends
  };
}
