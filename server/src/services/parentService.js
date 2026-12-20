import { Parent } from '../models/parentModel.js';
import { Student } from '../models/studentModel.js';
import { User } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex } from '../utils/pagination.js';
import { emptyPaginated, findOrFail, listPaginated } from '../utils/mongooseUtils.js';
import { getHodDepartmentId } from '../utils/scopeUtils.js';
import { createUserWithProfile } from './userOnboardingService.js';

const PARENT_POPULATE = [
  { path: 'user', select: 'name email role isActive lastLoginAt' },
  {
    path: 'linkedStudents.student',
    select: 'rollNumber admissionNumber department course batch section currentSemester academicStatus user',
    populate: [
      { path: 'user', select: 'name email' },
      { path: 'department', select: 'name code' },
      { path: 'section', select: 'name semester' }
    ]
  },
  { path: 'linkedStudents.verifiedBy', select: 'name email role' }
];

async function validateMappingStudents(mappings = []) {
  if (!mappings || mappings.length === 0) return [];
  const seen = new Set();
  const ids = [];

  for (const mapping of mappings) {
    if (seen.has(mapping.student)) {
      throw new AppError('Duplicate student in parent mapping list', 400, 'VALIDATION_ERROR');
    }
    seen.add(mapping.student);
    ids.push(mapping.student);
  }

  const count = await Student.countDocuments({ _id: { $in: ids } });
  if (count !== ids.length) {
    throw new AppError('One or more linked students do not exist', 400, 'VALIDATION_ERROR');
  }

  return mappings.map((mapping) => ({
    student: mapping.student,
    relationship: mapping.relationship,
    verificationStatus: 'pending',
    isPrimary: Boolean(mapping.isPrimary)
  }));
}

export async function listParents(query, user) {
  const filter = {};

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    const deptStudents = await Student.find({ department: hodDeptId }).select('_id').lean();
    if (deptStudents.length === 0) return emptyPaginated(query);
    filter['linkedStudents.student'] = { $in: deptStudents.map((s) => s._id) };
  }

  if (query.verificationStatus) {
    filter['linkedStudents.verificationStatus'] = query.verificationStatus;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    const matchedUsers = await User.find({
      role: 'parent',
      $or: [{ name: regex }, { email: regex }]
    }).select('_id').lean();
    filter.$or = [
      { phone: regex },
      { user: { $in: matchedUsers.map((u) => u._id) } }
    ];
  }

  return listPaginated(Parent, filter, query, {
    sort: { createdAt: -1 },
    populate: PARENT_POPULATE
  });
}

export async function getParentById(id, user) {
  const parent = await Parent.findById(id).populate(PARENT_POPULATE);
  if (!parent) {
    throw new AppError('Parent not found', 404, 'NOT_FOUND');
  }

  if (user.role === 'parent') {
    const parentUserId = parent.user?._id?.toString() || parent.user?.toString();
    if (parentUserId !== user._id.toString()) {
      throw new AppError('You do not have permission to view this parent profile', 403, 'FORBIDDEN');
    }
  } else if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    const hasDeptStudent = (parent.linkedStudents || []).some((m) => {
      const deptId = m.student?.department?._id?.toString() || m.student?.department?.toString();
      return deptId === hodDeptId;
    });
    if (!hasDeptStudent) {
      throw new AppError('You do not have permission to view this parent profile', 403, 'FORBIDDEN');
    }
  }

  return parent;
}

export async function getMyVerifiedStudents(user) {
  const parent = await Parent.findOne({ user: user._id }).populate({
    path: 'linkedStudents.student',
    populate: [
      { path: 'user', select: 'name email' },
      { path: 'department', select: 'name code' },
      { path: 'course', select: 'name code' },
      { path: 'batch', select: 'name startYear endYear' },
      { path: 'section', select: 'name semester room' }
    ]
  });

  if (!parent) {
    throw new AppError('Parent profile not found for this account', 404, 'NOT_FOUND');
  }

  const verifiedMappings = (parent.linkedStudents || []).filter(
    (mapping) => mapping.verificationStatus === 'verified' && mapping.student
  );

  return verifiedMappings.map((mapping) => ({
    mappingId: mapping._id,
    relationship: mapping.relationship,
    isPrimary: mapping.isPrimary,
    verifiedAt: mapping.verifiedAt,
    student: mapping.student
  }));
}

export async function createParent(payload) {
  const linkedStudents = await validateMappingStudents(payload.mappings);

  const { profile } = await createUserWithProfile(
    {
      name: payload.name,
      email: payload.email,
      password: payload.password,
      role: 'parent'
    },
    async (user) => Parent.create({
      user: user._id,
      phone: payload.phone || '',
      alternatePhone: payload.alternatePhone || '',
      occupation: payload.occupation || '',
      address: payload.address || '',
      linkedStudents
    })
  );

  return Parent.findById(profile._id).populate(PARENT_POPULATE);
}

export async function updateParent(id, payload) {
  const parent = await findOrFail(Parent, id, 'Parent');

  if (payload.name) {
    await User.updateOne({ _id: parent.user }, { $set: { name: payload.name } });
  }

  const { name, ...profileUpdates } = payload;
  Object.assign(parent, profileUpdates);
  await parent.save();

  return Parent.findById(parent._id).populate(PARENT_POPULATE);
}

export async function addParentMapping(parentId, payload) {
  const [parent] = await Promise.all([
    findOrFail(Parent, parentId, 'Parent'),
    findOrFail(Student, payload.student, 'Student')
  ]);

  const alreadyLinked = parent.linkedStudents.some(
    (m) => m.student.toString() === payload.student
  );
  if (alreadyLinked) {
    throw new AppError('This student is already linked to the parent', 409, 'DUPLICATE_RESOURCE');
  }

  parent.linkedStudents.push({
    student: payload.student,
    relationship: payload.relationship,
    verificationStatus: 'pending',
    isPrimary: Boolean(payload.isPrimary)
  });

  await parent.save();
  return Parent.findById(parent._id).populate(PARENT_POPULATE);
}

export async function verifyParentMapping(parentId, mappingId, payload, verifier) {
  const parent = await findOrFail(Parent, parentId, 'Parent');
  const mapping = parent.linkedStudents.id(mappingId);

  if (!mapping) {
    throw new AppError('Parent-student mapping not found', 404, 'NOT_FOUND');
  }

  mapping.verificationStatus = payload.verificationStatus;
  mapping.verifiedBy = verifier._id;
  mapping.verifiedAt = new Date();
  if (payload.remarks !== undefined) {
    mapping.remarks = payload.remarks;
  }

  await parent.save();
  return Parent.findById(parent._id).populate(PARENT_POPULATE);
}
