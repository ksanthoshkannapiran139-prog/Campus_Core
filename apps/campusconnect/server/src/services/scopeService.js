import mongoose from 'mongoose';
import {
  Parent,
  Section,
  Staff,
  Student,
  Subject,
  Timetable,
  User,
  USER_ROLES
} from '../models/campusCoreModels.js';
import { AppError } from '../utils/appError.js';

export function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildDirectPairKey(userIdA, userIdB) {
  const sorted = [userIdA.toString(), userIdB.toString()].sort();
  return `${sorted[0]}:${sorted[1]}`;
}

export async function getStaffScopeDetails(userId) {
  const staff = await Staff.findOne({ user: userId }).lean();
  if (!staff) return null;

  const [timetables, advisedSections, assignedSubjectDocs] = await Promise.all([
    Timetable.find({ faculty: staff._id, isActive: true }).select('section subject department').lean(),
    Section.find({ classAdvisor: staff._id, isActive: true }).select('_id department').lean(),
    staff.assignedSubjects?.length
      ? Subject.find({ _id: { $in: staff.assignedSubjects }, isActive: true })
          .select('department course semester')
          .lean()
      : Promise.resolve([])
  ]);

  let subjectMatchingSections = [];
  if (assignedSubjectDocs.length > 0) {
    subjectMatchingSections = await Section.find({
      isActive: true,
      $or: assignedSubjectDocs.map((sub) => ({
        department: sub.department,
        course: sub.course,
        semester: sub.semester
      }))
    })
      .select('_id')
      .lean();
  }

  const sectionIds = new Set([
    ...timetables.map((t) => t.section?.toString()).filter(Boolean),
    ...advisedSections.map((s) => s._id?.toString()).filter(Boolean),
    ...subjectMatchingSections.map((s) => s._id?.toString()).filter(Boolean)
  ]);

  return {
    staffId: staff._id.toString(),
    departmentId: staff.department?.toString() || null,
    sectionIds: [...sectionIds]
  };
}

export async function getAllowedPeerUserIdsForUser(user) {
  if (!user || !USER_ROLES.includes(user.role)) {
    return { unrestricted: false, userIds: new Set() };
  }

  if (['super_admin', 'admin'].includes(user.role)) {
    return { unrestricted: true, userIds: null };
  }

  const selfId = user._id.toString();
  const allowed = new Set();

  // Always allow reaching active College Admins / Super Admins
  const admins = await User.find({
    role: { $in: ['super_admin', 'admin'] },
    isActive: true,
    _id: { $ne: user._id }
  })
    .select('_id')
    .lean();
  for (const admin of admins) allowed.add(admin._id.toString());

  if (user.role === 'hod') {
    const hodStaff = await Staff.findOne({ user: user._id }).lean();
    if (!hodStaff) {
      throw new AppError('HOD staff profile is not configured for this account', 403, 'FORBIDDEN');
    }
    const departmentId = hodStaff.department;

    const [fellowHods, deptStaff, deptStudents] = await Promise.all([
      User.find({ role: 'hod', isActive: true, _id: { $ne: user._id } }).select('_id').lean(),
      Staff.find({ department: departmentId, employmentStatus: { $ne: 'inactive' } })
        .select('user')
        .lean(),
      Student.find({ department: departmentId, academicStatus: 'active' })
        .select('_id user')
        .lean()
    ]);

    for (const h of fellowHods) allowed.add(h._id.toString());
    for (const s of deptStaff) if (s.user) allowed.add(s.user.toString());

    const studentIds = [];
    for (const stu of deptStudents) {
      if (stu.user) allowed.add(stu.user.toString());
      studentIds.push(stu._id);
    }

    if (studentIds.length > 0) {
      const verifiedParents = await Parent.find({
        linkedStudents: {
          $elemMatch: { student: { $in: studentIds }, verificationStatus: 'verified' }
        }
      })
        .select('user')
        .lean();
      for (const p of verifiedParents) if (p.user) allowed.add(p.user.toString());
    }

    allowed.delete(selfId);
    return { unrestricted: false, userIds: allowed, departmentId: departmentId.toString() };
  }

  if (user.role === 'staff') {
    const scope = await getStaffScopeDetails(user._id);
    if (!scope) {
      allowed.delete(selfId);
      return { unrestricted: false, userIds: allowed };
    }

    const [deptColleagues, assignedStudents] = await Promise.all([
      Staff.find({ department: scope.departmentId, employmentStatus: { $ne: 'inactive' } })
        .select('user')
        .lean(),
      scope.sectionIds.length > 0
        ? Student.find({ section: { $in: scope.sectionIds }, academicStatus: 'active' })
            .select('_id user')
            .lean()
        : Promise.resolve([])
    ]);

    for (const c of deptColleagues) if (c.user) allowed.add(c.user.toString());

    const studentIds = [];
    for (const stu of assignedStudents) {
      if (stu.user) allowed.add(stu.user.toString());
      studentIds.push(stu._id);
    }

    if (studentIds.length > 0) {
      const verifiedParents = await Parent.find({
        linkedStudents: {
          $elemMatch: { student: { $in: studentIds }, verificationStatus: 'verified' }
        }
      })
        .select('user')
        .lean();
      for (const p of verifiedParents) if (p.user) allowed.add(p.user.toString());
    }

    allowed.delete(selfId);
    return {
      unrestricted: false,
      userIds: allowed,
      departmentId: scope.departmentId,
      sectionIds: scope.sectionIds
    };
  }

  if (user.role === 'student') {
    const student = await Student.findOne({ user: user._id }).lean();
    if (!student) {
      allowed.delete(selfId);
      return { unrestricted: false, userIds: allowed };
    }

    const [classmates, sectionDoc, timetableRows, deptSubjects, deptStaff] = await Promise.all([
      Student.find({ section: student.section, academicStatus: 'active' }).select('user').lean(),
      Section.findById(student.section).select('classAdvisor').lean(),
      Timetable.find({ section: student.section, isActive: true }).select('faculty').lean(),
      Subject.find({
        department: student.department,
        course: student.course,
        semester: student.currentSemester,
        isActive: true
      })
        .select('_id')
        .lean(),
      Staff.find({ department: student.department }).select('_id user assignedSubjects').lean()
    ]);

    for (const peer of classmates) if (peer.user) allowed.add(peer.user.toString());

    const matchingFacultyIds = new Set(
      timetableRows.map((row) => row.faculty?.toString()).filter(Boolean)
    );
    if (sectionDoc?.classAdvisor) {
      matchingFacultyIds.add(sectionDoc.classAdvisor.toString());
    }
    const subjectSet = new Set(deptSubjects.map((s) => s._id.toString()));

    for (const member of deptStaff) {
      const memberId = member._id.toString();
      const teachesSubject = (member.assignedSubjects || []).some((subId) =>
        subjectSet.has(subId.toString())
      );
      if (matchingFacultyIds.has(memberId) || teachesSubject) {
        if (member.user) allowed.add(member.user.toString());
      }
    }

    // Department HOD user
    const hodUsers = await User.find({
      role: 'hod',
      isActive: true,
      _id: { $in: deptStaff.map((s) => s.user).filter(Boolean) }
    })
      .select('_id')
      .lean();
    for (const h of hodUsers) allowed.add(h._id.toString());

    allowed.delete(selfId);
    return {
      unrestricted: false,
      userIds: allowed,
      departmentId: student.department.toString(),
      sectionIds: [student.section.toString()]
    };
  }

  if (user.role === 'parent') {
    const parent = await Parent.findOne({ user: user._id }).lean();
    const verifiedStudentIds = (parent?.linkedStudents || [])
      .filter((m) => m.verificationStatus === 'verified')
      .map((m) => m.student);

    if (verifiedStudentIds.length === 0) {
      allowed.delete(selfId);
      return { unrestricted: false, userIds: allowed };
    }

    const students = await Student.find({
      _id: { $in: verifiedStudentIds },
      academicStatus: 'active'
    })
      .select('department course section currentSemester')
      .lean();

    const sectionIds = [...new Set(students.map((s) => s.section?.toString()).filter(Boolean))];
    const departmentIds = [...new Set(students.map((s) => s.department?.toString()).filter(Boolean))];

    const [sections, timetables, deptStaff] = await Promise.all([
      sectionIds.length
        ? Section.find({ _id: { $in: sectionIds } }).select('classAdvisor').lean()
        : Promise.resolve([]),
      sectionIds.length
        ? Timetable.find({ section: { $in: sectionIds }, isActive: true }).select('faculty').lean()
        : Promise.resolve([]),
      departmentIds.length
        ? Staff.find({ department: { $in: departmentIds } }).select('_id user assignedSubjects').lean()
        : Promise.resolve([])
    ]);

    const staffMap = new Map(deptStaff.map((s) => [s._id.toString(), s]));
    for (const sec of sections) {
      const advisor = sec.classAdvisor && staffMap.get(sec.classAdvisor.toString());
      if (advisor?.user) allowed.add(advisor.user.toString());
    }
    for (const tt of timetables) {
      const fac = tt.faculty && staffMap.get(tt.faculty.toString());
      if (fac?.user) allowed.add(fac.user.toString());
    }

    // Department HOD(s) of verified children
    const hodUsers = await User.find({
      role: 'hod',
      isActive: true,
      _id: { $in: deptStaff.map((s) => s.user).filter(Boolean) }
    })
      .select('_id')
      .lean();
    for (const h of hodUsers) allowed.add(h._id.toString());

    allowed.delete(selfId);
    return { unrestricted: false, userIds: allowed, departmentIds };
  }

  return { unrestricted: false, userIds: new Set() };
}

export async function assertCanDirectMessage(initiatorUser, targetUserId) {
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    throw new AppError('Invalid target user identifier', 400, 'VALIDATION_ERROR');
  }
  if (initiatorUser._id.toString() === targetUserId.toString()) {
    throw new AppError('You cannot start a direct conversation with yourself', 400, 'VALIDATION_ERROR');
  }

  const targetUser = await User.findOne({ _id: targetUserId, isActive: true })
    .select('_id name email role isActive')
    .lean();

  if (!targetUser || !USER_ROLES.includes(targetUser.role)) {
    throw new AppError('Target user is unavailable for messaging', 404, 'NOT_FOUND');
  }

  const { unrestricted, userIds } = await getAllowedPeerUserIdsForUser(initiatorUser);
  if (!unrestricted && !userIds.has(targetUser._id.toString())) {
    throw new AppError(
      'You are not authorized to initiate direct communication with this user',
      403,
      'FORBIDDEN'
    );
  }

  return targetUser;
}

export async function assertCanCreateGroup(creatorUser, { groupCategory, department, section, memberIds }) {
  if (!['super_admin', 'admin', 'hod', 'staff'].includes(creatorUser.role)) {
    throw new AppError(
      'Only administrators, HODs, and faculty can create group conversations',
      403,
      'FORBIDDEN'
    );
  }

  if (groupCategory === 'admin' && !['super_admin', 'admin'].includes(creatorUser.role)) {
    throw new AppError('Only administrators can create administrative groups', 403, 'FORBIDDEN');
  }

  const scope = await getAllowedPeerUserIdsForUser(creatorUser);

  if (creatorUser.role === 'hod' && department && scope.departmentId && department.toString() !== scope.departmentId) {
    throw new AppError('HOD can only create groups within their own department', 403, 'FORBIDDEN');
  }

  if (creatorUser.role === 'staff') {
    if (groupCategory === 'department') {
      throw new AppError('Only administrators or HODs can create department-wide groups', 403, 'FORBIDDEN');
    }
    if (section && Array.isArray(scope.sectionIds) && !scope.sectionIds.includes(section.toString())) {
      throw new AppError('Staff can only create class groups for their assigned sections', 403, 'FORBIDDEN');
    }
  }

  const uniqueMemberIds = [...new Set(memberIds.map((id) => id.toString()))].filter(
    (id) => id !== creatorUser._id.toString()
  );

  if (uniqueMemberIds.length === 0) {
    return { verifiedUsers: [], scope };
  }

  const users = await User.find({
    _id: { $in: uniqueMemberIds },
    isActive: true,
    role: { $in: USER_ROLES }
  })
    .select('_id name email role isActive')
    .lean();

  if (users.length !== uniqueMemberIds.length) {
    throw new AppError('One or more selected members are invalid or inactive', 400, 'VALIDATION_ERROR');
  }

  if (!scope.unrestricted) {
    for (const candidate of users) {
      if (!scope.userIds.has(candidate._id.toString())) {
        throw new AppError(
          `You are not authorized to add ${candidate.name} (${candidate.role}) to this group`,
          403,
          'FORBIDDEN'
        );
      }
    }
  }

  return { verifiedUsers: users, scope };
}

export async function searchAuthorizedUsers(currentUser, { q = '', role, limit = 20 }) {
  const { unrestricted, userIds } = await getAllowedPeerUserIdsForUser(currentUser);

  const filter = {
    isActive: true,
    role: role && USER_ROLES.includes(role) ? role : { $in: USER_ROLES },
    _id: { $ne: currentUser._id }
  };

  if (!unrestricted) {
    const allowedArray = [...userIds];
    if (allowedArray.length === 0) {
      return [];
    }
    filter._id = { $in: allowedArray };
  }

  const trimmed = String(q || '').trim();
  if (trimmed) {
    const rx = new RegExp(escapeRegex(trimmed), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }

  return User.find(filter)
    .select('_id name email role isActive')
    .sort({ name: 1 })
    .limit(Math.min(Math.max(Number(limit) || 20, 1), 50))
    .lean();
}
