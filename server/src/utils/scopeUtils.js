import { Staff } from '../models/staffModel.js';
import { Student } from '../models/studentModel.js';
import { Parent } from '../models/parentModel.js';
import { Section } from '../models/sectionModel.js';
import { AppError } from './appError.js';

export async function getStaffProfileForUser(userId) {
  return Staff.findOne({ user: userId }).lean();
}

export async function getHodDepartmentId(user) {
  const staff = await getStaffProfileForUser(user._id);
  if (!staff) {
    throw new AppError('HOD staff profile is not configured for this account', 403, 'FORBIDDEN');
  }
  return staff.department.toString();
}

export async function getStudentProfileForUser(userId) {
  return Student.findOne({ user: userId }).lean();
}

export async function getParentVerifiedStudentIds(userId) {
  const parent = await Parent.findOne({ user: userId }).lean();
  if (!parent) return [];

  return (parent.linkedStudents || [])
    .filter((mapping) => mapping.verificationStatus === 'verified')
    .map((mapping) => mapping.student.toString());
}

export async function getAcademicScope(user) {
  if (!user) {
    throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  }

  if (['super_admin', 'admin', 'principal'].includes(user.role)) {
    return { type: 'all' };
  }

  if (user.role === 'hod') {
    const departmentId = await getHodDepartmentId(user);
    return { type: 'department', departmentId };
  }

  if (user.role === 'staff') {
    const staff = await getStaffProfileForUser(user._id);
    if (!staff) {
      return { type: 'empty' };
    }
    const advisedSections = await Section.find({ classAdvisor: staff._id }).select('_id').lean();
    return {
      type: 'staff',
      staffId: staff._id.toString(),
      departmentId: staff.department.toString(),
      assignedSubjectIds: (staff.assignedSubjects || []).map((id) => id.toString()),
      advisedSectionIds: advisedSections.map((s) => s._id.toString())
    };
  }

  if (user.role === 'student') {
    const student = await getStudentProfileForUser(user._id);
    if (!student) {
      return { type: 'empty' };
    }
    return {
      type: 'students',
      studentIds: [student._id.toString()],
      departmentIds: [student.department.toString()],
      courseIds: [student.course.toString()],
      batchIds: [student.batch.toString()],
      sectionIds: [student.section.toString()]
    };
  }

  if (user.role === 'parent') {
    const verifiedIds = await getParentVerifiedStudentIds(user._id);
    if (verifiedIds.length === 0) {
      return { type: 'empty' };
    }
    const students = await Student.find({ _id: { $in: verifiedIds } })
      .select('department course batch section')
      .lean();

    if (students.length === 0) {
      return { type: 'empty' };
    }

    return {
      type: 'students',
      studentIds: verifiedIds,
      departmentIds: [...new Set(students.map((s) => s.department.toString()))],
      courseIds: [...new Set(students.map((s) => s.course.toString()))],
      batchIds: [...new Set(students.map((s) => s.batch.toString()))],
      sectionIds: [...new Set(students.map((s) => s.section.toString()))]
    };
  }

  return { type: 'empty' };
}
