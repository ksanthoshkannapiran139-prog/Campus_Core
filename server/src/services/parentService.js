import crypto from 'crypto';
import { z } from 'zod';
import { Parent, PARENT_RELATIONSHIPS } from '../models/parentModel.js';
import { Student } from '../models/studentModel.js';
import { User } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import {
  buildParentImportTemplateBuffer,
  parseParentImportWorkbook
} from '../utils/peopleExcelUtils.js';
import { escapeRegex } from '../utils/pagination.js';
import { emptyPaginated, findOrFail, listPaginated } from '../utils/mongooseUtils.js';
import { getHodDepartmentId } from '../utils/scopeUtils.js';
import { createUserWithProfile } from './userOnboardingService.js';
import { recordAuditLog } from './auditService.js';
import { notifyParentVerification } from './notificationService.js';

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

export async function addParentMapping(parentId, payload, actor = null) {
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

  await recordAuditLog({
    actor,
    action: 'parent.mapping_create',
    entityType: 'Parent',
    entityId: parent._id.toString(),
    summary: `Linked student ${payload.student} to parent ${parent._id} (${payload.relationship})`,
    metadata: { parentId: parent._id.toString(), studentId: payload.student, relationship: payload.relationship }
  });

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

  await recordAuditLog({
    actor: verifier,
    action: 'parent.mapping_verify',
    entityType: 'Parent',
    entityId: parent._id.toString(),
    summary: `Set parent-student mapping ${mappingId} verification status to ${payload.verificationStatus}`,
    metadata: {
      parentId: parent._id.toString(),
      mappingId: mappingId.toString(),
      studentId: mapping.student?.toString(),
      verificationStatus: payload.verificationStatus
    }
  });

  await notifyParentVerification({ parent, mapping });

  return Parent.findById(parent._id).populate(PARENT_POPULATE);
}

const parentExcelRowSchema = z.object({
  parentName: z.string().trim().min(2, 'Parent name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email address is required').max(254),
  contactNumber: z.string().trim().min(5, 'Contact number is required').max(20),
  studentRollNumber: z.string().trim().min(2, 'Student roll number is required').max(30),
  relationship: z.enum(PARENT_RELATIONSHIPS).default('guardian')
});

function generateInitialParentPassword() {
  return `${crypto.randomBytes(24).toString('base64url')}Aa1`;
}

export async function generateParentImportTemplate() {
  return buildParentImportTemplateBuffer();
}

async function analyzeParentExcelImport(buffer) {
  const { rows } = await parseParentImportWorkbook(buffer);

  const candidateRolls = [
    ...new Set(rows.map((r) => (r.studentRollNumber || '').trim().toUpperCase()).filter(Boolean))
  ];
  const candidateEmails = [
    ...new Set(rows.map((r) => (r.email || '').trim().toLowerCase()).filter(Boolean))
  ];

  const [students, existingUsers] = await Promise.all([
    candidateRolls.length > 0
      ? Student.find({ rollNumber: { $in: candidateRolls } })
          .select('_id rollNumber user')
          .populate('user', 'name')
          .lean()
      : [],
    candidateEmails.length > 0
      ? User.find({ email: { $in: candidateEmails } }).select('_id email role').lean()
      : []
  ]);

  const studentByRoll = new Map(students.map((s) => [s.rollNumber.toUpperCase(), s]));
  const userByEmail = new Map(existingUsers.map((u) => [u.email.toLowerCase(), u]));
  const existingParentUserIds = existingUsers
    .filter((u) => u.role === 'parent')
    .map((u) => u._id);
  const existingParents = existingParentUserIds.length > 0
    ? await Parent.find({ user: { $in: existingParentUserIds } })
        .select('_id user linkedStudents')
        .lean()
    : [];
  const parentByUserId = new Map(existingParents.map((p) => [p.user.toString(), p]));

  const seenPairsInFile = new Set();
  const stagedParentsInFile = new Map();
  const validRows = [];
  const errors = [];

  for (const raw of rows) {
    const rowNum = raw.rowNumber;
    const emailLower = (raw.email || '').trim().toLowerCase();
    const rollUpper = (raw.studentRollNumber || '').trim().toUpperCase();
    const identifier = emailLower || rollUpper || `row-${rowNum}`;
    const rowErrors = [];

    const parsed = parentExcelRowSchema.safeParse({
      parentName: raw.parentName,
      email: raw.email,
      contactNumber: raw.contactNumber,
      studentRollNumber: raw.studentRollNumber,
      relationship: raw.relationship ? raw.relationship.toLowerCase() : 'guardian'
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        rowErrors.push(issue.message);
      }
    }

    const student = rollUpper ? studentByRoll.get(rollUpper) : null;
    if (rollUpper && !student) {
      rowErrors.push(`Student roll number '${rollUpper}' was not found`);
    }

    const existingUser = emailLower ? userByEmail.get(emailLower) : null;
    const existingParent = existingUser && existingUser.role === 'parent'
      ? parentByUserId.get(existingUser._id.toString()) || null
      : null;

    if (existingUser && existingUser.role !== 'parent') {
      rowErrors.push(`Email '${emailLower}' belongs to a non-parent (${existingUser.role}) account`);
    }

    if (emailLower && rollUpper) {
      const pairKey = `${emailLower}|${rollUpper}`;
      if (seenPairsInFile.has(pairKey)) {
        rowErrors.push(`Duplicate mapping (${emailLower} -> ${rollUpper}) inside uploaded file`);
      }
      seenPairsInFile.add(pairKey);
    }

    if (existingParent && student) {
      const alreadyLinked = (existingParent.linkedStudents || []).some(
        (m) => m.student.toString() === student._id.toString()
      );
      if (alreadyLinked) {
        rowErrors.push(`Student '${rollUpper}' is already linked to parent '${emailLower}'`);
      }
    }

    if (rowErrors.length > 0) {
      errors.push({
        row: rowNum,
        identifier,
        reasons: rowErrors,
        message: rowErrors.join('; ')
      });
      continue;
    }

    const isExistingDbParent = Boolean(existingParent);
    const alreadyStagedInFile = stagedParentsInFile.has(emailLower);
    if (!isExistingDbParent && !alreadyStagedInFile) {
      stagedParentsInFile.set(emailLower, true);
    }

    validRows.push({
      row: rowNum,
      parentName: parsed.data.parentName,
      email: emailLower,
      contactNumber: parsed.data.contactNumber,
      studentRollNumber: rollUpper,
      studentName: student.user?.name || '',
      studentId: student._id.toString(),
      relationship: parsed.data.relationship,
      verificationStatus: 'pending',
      action: isExistingDbParent || alreadyStagedInFile ? 'link_child' : 'create_parent',
      existingParentId: existingParent ? existingParent._id.toString() : null
    });
  }

  const uniqueEmails = new Set(validRows.map((r) => r.email));

  return {
    totalRows: rows.length,
    validCount: validRows.length,
    invalidCount: errors.length,
    uniqueParentCount: uniqueEmails.size,
    validRows,
    errors
  };
}

export async function previewParentExcelImport(buffer) {
  const analysis = await analyzeParentExcelImport(buffer);
  return {
    totalRows: analysis.totalRows,
    validCount: analysis.validCount,
    invalidCount: analysis.invalidCount,
    uniqueParentCount: analysis.uniqueParentCount,
    validRows: analysis.validRows.map(({ studentId, existingParentId, ...publicRow }) => publicRow),
    errors: analysis.errors
  };
}

export async function confirmParentExcelImport(buffer, actor = null, req = null) {
  const analysis = await analyzeParentExcelImport(buffer);

  if (analysis.validRows.length === 0) {
    throw new AppError(
      'No valid parent mapping rows available to import; please resolve validation errors first',
      400,
      'VALIDATION_ERROR'
    );
  }

  const createdParentByEmail = new Map();
  const imported = [];
  const runtimeErrors = [...analysis.errors];
  let createdParentsCount = 0;
  let linkedChildrenCount = 0;

  for (const row of analysis.validRows) {
    try {
      let targetParentId = row.existingParentId || createdParentByEmail.get(row.email) || null;

      if (!targetParentId) {
        const created = await createParent({
          name: row.parentName,
          email: row.email,
          password: generateInitialParentPassword(),
          phone: row.contactNumber,
          mappings: [
            {
              student: row.studentId,
              relationship: row.relationship,
              isPrimary: true
            }
          ]
        });
        targetParentId = created._id.toString();
        createdParentByEmail.set(row.email, targetParentId);
        createdParentsCount += 1;
        linkedChildrenCount += 1;
      } else {
        await addParentMapping(
          targetParentId,
          {
            student: row.studentId,
            relationship: row.relationship,
            isPrimary: false
          },
          actor
        );
        linkedChildrenCount += 1;
      }

      imported.push({
        row: row.row,
        parentId: targetParentId,
        email: row.email,
        studentRollNumber: row.studentRollNumber,
        verificationStatus: 'pending',
        action: row.action
      });
    } catch (error) {
      runtimeErrors.push({
        row: row.row,
        identifier: row.email || row.studentRollNumber,
        reasons: [error.message],
        message: error.message
      });
    }
  }

  await recordAuditLog({
    actor,
    action: 'parent.bulk_import',
    entityType: 'Parent',
    entityId: '',
    summary: `Bulk imported parent mappings (${createdParentsCount} parents created, ${linkedChildrenCount} pending child links, ${runtimeErrors.length} failed)`,
    metadata: {
      totalRows: analysis.totalRows,
      createdParentsCount,
      linkedChildrenCount,
      failedCount: runtimeErrors.length,
      verificationStatus: 'pending'
    },
    req
  });

  return {
    totalRows: analysis.totalRows,
    createdParentsCount,
    linkedChildrenCount,
    importedCount: imported.length,
    failedCount: runtimeErrors.length,
    initialPasswordProvisioned: true,
    imported,
    errors: runtimeErrors
  };
}
