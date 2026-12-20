import { Department } from '../models/departmentModel.js';
import { Student } from '../models/studentModel.js';
import { Staff } from '../models/staffModel.js';
import { Examination } from '../models/examinationModel.js';
import { Timetable } from '../models/timetableModel.js';
import { Attendance } from '../models/attendanceModel.js';
import { Result } from '../models/resultModel.js';
import { AcademicEvent } from '../models/academicEventModel.js';
import { User } from '../models/userModel.js';
import { getAcademicScope, getStaffProfileForUser } from '../utils/scopeUtils.js';
import { getAttendanceSummary } from './attendanceService.js';

export async function getDashboardSummary(user) {
  if (user.role === 'hod') {
    const staffProfile = await getStaffProfileForUser(user._id);
    if (!staffProfile?.department) {
      return {
        role: user.role,
        metrics: [
          { label: 'Department students', value: 0 },
          { label: 'Department faculty', value: 0 },
          { label: 'Attendance sessions', value: 0 },
          { label: 'Department exams', value: 0 }
        ]
      };
    }

    const deptFilter = { department: staffProfile.department };
    const [students, staff, sessions, exams] = await Promise.all([
      Student.countDocuments({ ...deptFilter, academicStatus: 'active' }),
      Staff.countDocuments({ ...deptFilter, employmentStatus: 'active' }),
      Attendance.countDocuments(deptFilter),
      Examination.countDocuments(deptFilter)
    ]);
    return {
      role: user.role,
      metrics: [
        { label: 'Department students', value: students },
        { label: 'Department faculty', value: staff },
        { label: 'Attendance sessions', value: sessions },
        { label: 'Department exams', value: exams }
      ]
    };
  }

  const scope = await getAcademicScope(user);

  if (user.role === 'super_admin' || user.role === 'admin') {
    const [departments, users, students, staff] = await Promise.all([
      Department.countDocuments({ isActive: true }),
      User.countDocuments({ isActive: true }),
      Student.countDocuments({ academicStatus: 'active' }),
      Staff.countDocuments({ employmentStatus: 'active' })
    ]);
    return {
      role: user.role,
      metrics: [
        { label: 'Departments', value: departments },
        { label: 'Active users', value: users },
        { label: 'Students', value: students },
        { label: 'Faculty & staff', value: staff }
      ]
    };
  }

  if (user.role === 'principal') {
    const [departments, students, exams, upcomingEvents] = await Promise.all([
      Department.countDocuments({ isActive: true }),
      Student.countDocuments({ academicStatus: 'active' }),
      Examination.countDocuments({ status: { $in: ['scheduled', 'ongoing', 'completed'] } }),
      AcademicEvent.countDocuments({ endDate: { $gte: new Date() } })
    ]);
    return {
      role: user.role,
      metrics: [
        { label: 'Departments', value: departments },
        { label: 'Active students', value: students },
        { label: 'Active examinations', value: exams },
        { label: 'Upcoming calendar events', value: upcomingEvents }
      ]
    };
  }

  if (user.role === 'staff') {
    if (scope.type !== 'staff') {
      return {
        role: user.role,
        metrics: [
          { label: 'Assigned subjects', value: 0 },
          { label: 'Weekly classes', value: 0 },
          { label: 'Attendance marked', value: 0 },
          { label: 'Advised sections', value: 0 }
        ]
      };
    }

    const [weeklyClasses, markedSessions] = await Promise.all([
      Timetable.countDocuments({ faculty: scope.staffId, isActive: true }),
      Attendance.countDocuments({ markedBy: user._id })
    ]);
    return {
      role: user.role,
      metrics: [
        { label: 'Assigned subjects', value: scope.assignedSubjectIds.length },
        { label: 'Weekly classes', value: weeklyClasses },
        { label: 'Attendance marked', value: markedSessions },
        { label: 'Advised sections', value: scope.advisedSectionIds.length }
      ]
    };
  }

  if (user.role === 'student' || user.role === 'parent') {
    if (scope.type !== 'students') {
      return {
        role: user.role,
        metrics: [
          { label: 'Linked students', value: 0 },
          { label: 'Attendance', value: '—' },
          { label: 'Weekly classes', value: 0 },
          { label: 'Published results', value: 0 }
        ]
      };
    }

    const [attendanceSummary, weeklyClasses, publishedResults] = await Promise.all([
      getAttendanceSummary({}, user),
      Timetable.countDocuments({ section: { $in: scope.sectionIds }, isActive: true }),
      Result.countDocuments({ student: { $in: scope.studentIds }, isPublished: true })
    ]);

    const firstPct = attendanceSummary.students[0]?.overall?.displayAttendancePercentage;
    return {
      role: user.role,
      metrics: [
        { label: user.role === 'parent' ? 'Verified students' : 'Active enrollments', value: scope.studentIds.length },
        { label: 'Attendance', value: firstPct !== null && firstPct !== undefined ? `${firstPct}%` : '—' },
        { label: 'Weekly classes', value: weeklyClasses },
        { label: 'Published results', value: publishedResults }
      ]
    };
  }

  return { role: user.role, metrics: [] };
}
