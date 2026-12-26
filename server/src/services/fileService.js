import { FileRecord } from '../models/fileModel.js';
import { Student } from '../models/studentModel.js';
import { Staff } from '../models/staffModel.js';
import { Department } from '../models/departmentModel.js';
import { Timetable } from '../models/timetableModel.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex } from '../utils/pagination.js';
import { emptyPaginated, findOrFail, listPaginated } from '../utils/mongooseUtils.js';
import { getAcademicScope } from '../utils/scopeUtils.js';
import { validateUploadedDocumentFile } from '../utils/fileSecurityUtils.js';
import { generateServerStorageKey } from '../storage/localStorageProvider.js';
import { getStorageProvider } from '../storage/storageProvider.js';
import { recordAuditLog } from './auditService.js';

const FILE_POPULATE = [
  {
    path: 'student',
    select: 'rollNumber user department',
    populate: { path: 'user', select: 'name' }
  },
  {
    path: 'staff',
    select: 'employeeId user department',
    populate: { path: 'user', select: 'name' }
  },
  { path: 'department', select: 'name code' },
  { path: 'uploadedBy', select: 'name role' }
];

const STAFF_READABLE_STUDENT_CATEGORIES = new Set([
  'student_certificate',
  'academic_document'
]);

const STUDENT_OWN_CATEGORIES = new Set([
  'student_certificate',
  'student_identity',
  'academic_document'
]);

const STAFF_OWN_CATEGORIES = new Set([
  'staff_certificate',
  'staff_employment'
]);

function stripInternalFileFields(doc) {
  const obj = typeof doc?.toObject === 'function' ? doc.toObject() : { ...doc };
  delete obj.storageKey;
  return obj;
}

async function resolveStaffAllowedSectionIds(scope) {
  const allowed = new Set(scope.advisedSectionIds || []);
  if (scope.staffId && scope.assignedSubjectIds?.length > 0) {
    const entries = await Timetable.find({
      faculty: scope.staffId,
      isActive: true,
      subject: { $in: scope.assignedSubjectIds }
    })
      .select('section')
      .lean();
    for (const entry of entries) {
      if (entry.section) allowed.add(entry.section.toString());
    }
  }
  return [...allowed];
}

function validateCategoryOwnerCombination(category, ownerType) {
  if (['student_certificate', 'student_identity'].includes(category) && ownerType !== 'student') {
    throw new AppError(
      `Category '${category}' requires ownerType 'student'`,
      400,
      'VALIDATION_ERROR'
    );
  }
  if (['staff_certificate', 'staff_employment'].includes(category) && ownerType !== 'staff') {
    throw new AppError(
      `Category '${category}' requires ownerType 'staff'`,
      400,
      'VALIDATION_ERROR'
    );
  }
  if (category === 'academic_document' && !['student', 'department', 'institution'].includes(ownerType)) {
    throw new AppError(
      "Category 'academic_document' requires ownerType 'student', 'department', or 'institution'",
      400,
      'VALIDATION_ERROR'
    );
  }
}

async function resolveAndAuthorizeUploadTarget(body, user) {
  const { category, ownerType } = body;
  validateCategoryOwnerCombination(category, ownerType);

  if (user.role === 'parent') {
    throw new AppError('Your role does not have permission to upload documents', 403, 'FORBIDDEN');
  }

  const scope = await getAcademicScope(user);

  if (ownerType === 'student') {
    let targetStudentId = body.student;
    if (user.role === 'student') {
      if (scope.type !== 'students' || !scope.studentIds[0]) {
        throw new AppError('Student profile not found for this account', 403, 'FORBIDDEN');
      }
      targetStudentId = targetStudentId || scope.studentIds[0];
      if (targetStudentId !== scope.studentIds[0]) {
        throw new AppError('Students can only upload documents for their own profile', 403, 'FORBIDDEN');
      }
      if (!STUDENT_OWN_CATEGORIES.has(category)) {
        throw new AppError('Invalid document category for student upload', 403, 'FORBIDDEN');
      }
    } else if (!targetStudentId) {
      throw new AppError('Student ID is required for student documents', 400, 'VALIDATION_ERROR');
    }

    const studentDoc = await findOrFail(Student, targetStudentId, 'Student');
    const studentDeptId = studentDoc.department.toString();

    if (user.role === 'hod' && studentDeptId !== scope.departmentId) {
      throw new AppError('HOD can only upload documents for students in their department', 403, 'FORBIDDEN');
    }

    if (user.role === 'staff') {
      if (category === 'student_identity') {
        throw new AppError('Staff cannot upload private student identity documents', 403, 'FORBIDDEN');
      }
      const allowedSections = await resolveStaffAllowedSectionIds(scope);
      if (!allowedSections.includes(studentDoc.section.toString())) {
        throw new AppError(
          'Staff can only upload documents for students in their assigned sections',
          403,
          'FORBIDDEN'
        );
      }
    }

    return {
      student: studentDoc._id,
      staff: null,
      department: studentDoc.department
    };
  }

  if (ownerType === 'staff') {
    if (user.role === 'student') {
      throw new AppError('Students cannot upload staff documents', 403, 'FORBIDDEN');
    }
    let targetStaffId = body.staff;
    if (user.role === 'staff') {
      if (scope.type !== 'staff' || !scope.staffId) {
        throw new AppError('Staff profile not found for this account', 403, 'FORBIDDEN');
      }
      targetStaffId = targetStaffId || scope.staffId;
      if (targetStaffId !== scope.staffId) {
        throw new AppError('Staff can only upload their own staff documents', 403, 'FORBIDDEN');
      }
      if (!STAFF_OWN_CATEGORIES.has(category)) {
        throw new AppError('Invalid document category for staff upload', 403, 'FORBIDDEN');
      }
    } else if (!targetStaffId) {
      throw new AppError('Staff ID is required for staff documents', 400, 'VALIDATION_ERROR');
    }

    const staffDoc = await findOrFail(Staff, targetStaffId, 'Staff');
    if (user.role === 'hod' && staffDoc.department.toString() !== scope.departmentId) {
      throw new AppError('HOD can only upload documents for staff in their department', 403, 'FORBIDDEN');
    }

    return {
      student: null,
      staff: staffDoc._id,
      department: staffDoc.department
    };
  }

  if (ownerType === 'department') {
    if (user.role === 'student') {
      throw new AppError('Students cannot upload department documents', 403, 'FORBIDDEN');
    }
    const targetDeptId =
      body.department || (['hod', 'staff'].includes(user.role) ? scope.departmentId : null);
    if (!targetDeptId) {
      throw new AppError('Department ID is required for department documents', 400, 'VALIDATION_ERROR');
    }
    const deptDoc = await findOrFail(Department, targetDeptId, 'Department');
    if (['hod', 'staff'].includes(user.role) && deptDoc._id.toString() !== scope.departmentId) {
      throw new AppError('You can only upload documents for your assigned department', 403, 'FORBIDDEN');
    }

    return {
      student: null,
      staff: null,
      department: deptDoc._id
    };
  }

  // ownerType === 'institution'
  if (!['super_admin', 'admin'].includes(user.role)) {
    throw new AppError('Only Super Admin or Admin can upload institution-wide documents', 403, 'FORBIDDEN');
  }
  return {
    student: null,
    staff: null,
    department: null
  };
}

export async function uploadDocument({ body, file }, user, req) {
  const fileMeta = validateUploadedDocumentFile(file);
  const refs = await resolveAndAuthorizeUploadTarget(body, user);

  const storageKey = generateServerStorageKey({
    category: body.category,
    extension: fileMeta.extension
  });

  const provider = getStorageProvider();
  const savedStorage = await provider.saveFile({
    buffer: file.buffer,
    storageKey,
    mimeType: fileMeta.mimeType
  });

  let created;
  try {
    created = await FileRecord.create({
      title: body.title,
      description: body.description || '',
      category: body.category,
      ownerType: body.ownerType,
      originalName: fileMeta.originalName,
      mimeType: fileMeta.mimeType,
      extension: fileMeta.extension,
      sizeBytes: fileMeta.sizeBytes,
      sha256: fileMeta.sha256,
      storageProvider: savedStorage.storageProvider,
      storageKey: savedStorage.storageKey,
      student: refs.student,
      staff: refs.staff,
      department: refs.department,
      uploadedBy: user._id
    });
  } catch (error) {
    await provider.deleteFile({ storageKey: savedStorage.storageKey });
    throw error;
  }

  await recordAuditLog({
    actor: user,
    action: 'file.upload',
    entityType: 'File',
    entityId: created._id.toString(),
    summary: `Uploaded ${created.category} document '${created.title}' (${created.sizeBytes} bytes)`,
    metadata: {
      title: created.title,
      category: created.category,
      ownerType: created.ownerType,
      mimeType: created.mimeType,
      sizeBytes: created.sizeBytes
    },
    req
  });

  const populated = await FileRecord.findById(created._id).populate(FILE_POPULATE);
  return stripInternalFileFields(populated || created);
}

async function buildListScopeFilter(user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return null;

  if (['super_admin', 'admin'].includes(user.role)) {
    return {};
  }

  if (scope.type === 'department') {
    return {
      $or: [
        { department: scope.departmentId },
        { ownerType: 'institution', category: 'academic_document' }
      ]
    };
  }

  if (scope.type === 'staff') {
    const allowedSections = await resolveStaffAllowedSectionIds(scope);
    const allowedStudents = allowedSections.length
      ? await Student.find({ section: { $in: allowedSections } }).select('_id').lean()
      : [];
    const allowedStudentIds = allowedStudents.map((s) => s._id);

    const orClauses = [
      { ownerType: 'staff', staff: scope.staffId },
      { ownerType: 'department', department: scope.departmentId, category: 'academic_document' },
      { ownerType: 'institution', category: 'academic_document' }
    ];
    if (allowedStudentIds.length > 0) {
      orClauses.push({
        ownerType: 'student',
        student: { $in: allowedStudentIds },
        category: { $in: [...STAFF_READABLE_STUDENT_CATEGORIES] }
      });
    }
    return { $or: orClauses };
  }

  if (scope.type === 'students') {
    return {
      $or: [
        { ownerType: 'student', student: { $in: scope.studentIds } },
        {
          ownerType: 'department',
          department: { $in: scope.departmentIds },
          category: 'academic_document'
        },
        { ownerType: 'institution', category: 'academic_document' }
      ]
    };
  }

  return null;
}

export async function listDocuments(query = {}, user) {
  const scopeFilter = await buildListScopeFilter(user);
  if (!scopeFilter) return emptyPaginated(query);

  const andClauses = [{ status: { $ne: 'pending_delete' } }];
  if (Object.keys(scopeFilter).length > 0) {
    andClauses.push(scopeFilter);
  }

  const direct = {};
  if (query.category) direct.category = query.category;
  if (query.ownerType) direct.ownerType = query.ownerType;
  if (query.student) direct.student = query.student;
  if (query.staff) direct.staff = query.staff;
  if (query.department) direct.department = query.department;
  if (Object.keys(direct).length > 0) {
    andClauses.push(direct);
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    andClauses.push({
      $or: [{ title: regex }, { originalName: regex }, { description: regex }]
    });
  }

  const filter = andClauses.length === 0 ? {} : andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

  const result = await listPaginated(FileRecord, filter, query, {
    sort: { createdAt: -1 },
    populate: FILE_POPULATE
  });

  return {
    ...result,
    items: result.items.map(stripInternalFileFields)
  };
}

async function assertAuthorizedFileAccess(fileDoc, user, action) {
  if (!fileDoc || fileDoc.status === 'pending_delete') {
    throw new AppError('Document not found', 404, 'NOT_FOUND');
  }

  if (['super_admin', 'admin'].includes(user.role)) {
    return;
  }

  if (action === 'delete' && user.role === 'parent') {
    throw new AppError('Your role does not have permission to delete documents', 403, 'FORBIDDEN');
  }

  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') {
    throw new AppError('You do not have permission to access this document', 403, 'FORBIDDEN');
  }

  const fileDeptId = fileDoc.department?._id?.toString() || fileDoc.department?.toString() || '';
  const fileStudentId = fileDoc.student?._id?.toString() || fileDoc.student?.toString() || '';
  const fileStaffId = fileDoc.staff?._id?.toString() || fileDoc.staff?.toString() || '';
  const uploadedById = fileDoc.uploadedBy?._id?.toString() || fileDoc.uploadedBy?.toString() || '';
  const userId = user._id.toString();

  if (scope.type === 'department') {
    if (fileDoc.ownerType === 'institution' && fileDoc.category === 'academic_document') {
      if (action === 'delete') {
        throw new AppError('HOD cannot delete institution-wide documents', 403, 'FORBIDDEN');
      }
      return;
    }
    if (fileDeptId !== scope.departmentId) {
      throw new AppError('HOD can only access documents within their assigned department', 403, 'FORBIDDEN');
    }
    return;
  }

  if (scope.type === 'staff') {
    if (fileDoc.ownerType === 'staff') {
      if (fileStaffId !== scope.staffId) {
        throw new AppError('Staff cannot access other staff members documents', 403, 'FORBIDDEN');
      }
      if (action === 'delete' && uploadedById !== userId) {
        throw new AppError('You can only delete documents you uploaded', 403, 'FORBIDDEN');
      }
      return;
    }

    if (fileDoc.ownerType === 'student') {
      if (!STAFF_READABLE_STUDENT_CATEGORIES.has(fileDoc.category)) {
        throw new AppError('Staff cannot access private student identity documents', 403, 'FORBIDDEN');
      }
      const studentDoc = await Student.findById(fileStudentId).select('section').lean();
      const allowedSections = await resolveStaffAllowedSectionIds(scope);
      if (!studentDoc || !allowedSections.includes(studentDoc.section?.toString())) {
        throw new AppError('You do not have permission to access this student document', 403, 'FORBIDDEN');
      }
      if (action === 'delete' && uploadedById !== userId) {
        throw new AppError('Staff can only delete student documents they uploaded', 403, 'FORBIDDEN');
      }
      return;
    }

    if (fileDoc.ownerType === 'department' && fileDeptId === scope.departmentId && fileDoc.category === 'academic_document') {
      if (action === 'delete' && uploadedById !== userId) {
        throw new AppError('Staff can only delete department documents they uploaded', 403, 'FORBIDDEN');
      }
      return;
    }

    if (fileDoc.ownerType === 'institution' && fileDoc.category === 'academic_document' && action !== 'delete') {
      return;
    }

    throw new AppError('You do not have permission to access this document', 403, 'FORBIDDEN');
  }

  if (scope.type === 'students') {
    if (fileDoc.ownerType === 'student' && scope.studentIds.includes(fileStudentId)) {
      if (action === 'delete') {
        if (user.role !== 'student' || uploadedById !== userId) {
          throw new AppError('You can only delete own documents you uploaded', 403, 'FORBIDDEN');
        }
      }
      return;
    }

    if (
      action !== 'delete' &&
      fileDoc.category === 'academic_document' &&
      (fileDoc.ownerType === 'institution' ||
        (fileDoc.ownerType === 'department' && scope.departmentIds.includes(fileDeptId)))
    ) {
      return;
    }

    throw new AppError('You do not have permission to access this document', 403, 'FORBIDDEN');
  }

  throw new AppError('You do not have permission to access this document', 403, 'FORBIDDEN');
}

export async function getDocumentById(id, user) {
  const doc = await FileRecord.findById(id).populate(FILE_POPULATE);
  await assertAuthorizedFileAccess(doc, user, 'read');
  return stripInternalFileFields(doc);
}

export async function downloadDocument(id, user) {
  const doc = await FileRecord.findById(id).select('+storageKey');
  await assertAuthorizedFileAccess(doc, user, 'download');

  const provider = getStorageProvider(doc.storageProvider);
  let stream;
  try {
    stream = await provider.readFileStream({ storageKey: doc.storageKey });
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new AppError('Stored document file is unavailable', 404, 'NOT_FOUND');
    }
    throw error;
  }

  return {
    stream,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes
  };
}

function sanitizeDeleteErrorMessage(error) {
  const raw = String(error?.code || error?.message || 'UNKNOWN_ERROR');
  return raw.replace(/[A-Za-z]:\\[^\s]+|\/[^\s]+/g, '[path]').slice(0, 200);
}

export async function deleteDocument(id, user, req) {
  const doc = await FileRecord.findById(id).select('+storageKey');
  await assertAuthorizedFileAccess(doc, user, 'delete');

  const provider = getStorageProvider(doc.storageProvider);

  // Phase 1: Transition metadata to pending_delete before removing storage bytes
  const claim = await FileRecord.updateOne(
    { _id: doc._id, status: { $ne: 'pending_delete' } },
    { $set: { status: 'pending_delete', deleteAttemptedAt: new Date(), deleteError: '' } }
  );
  if (claim?.matchedCount === 0) {
    throw new AppError('Document is already being deleted or no longer exists', 409, 'DELETE_IN_PROGRESS');
  }

  // Phase 2: Remove object from storage provider; roll back metadata if storage deletion fails
  try {
    await provider.deleteFile({ storageKey: doc.storageKey });
  } catch (storageError) {
    const safeReason = sanitizeDeleteErrorMessage(storageError);
    await FileRecord.updateOne(
      { _id: doc._id },
      { $set: { status: 'active', deleteError: safeReason } }
    ).catch(() => {});

    await recordAuditLog({
      actor: user,
      action: 'file.delete',
      entityType: 'File',
      entityId: doc._id.toString(),
      summary: `Failed deleting ${doc.category} document '${doc.title}' from storage`,
      metadata: {
        title: doc.title,
        category: doc.category,
        ownerType: doc.ownerType,
        stage: 'storage_delete',
        reason: safeReason
      },
      status: 'failure',
      req
    });

    throw new AppError(
      'Failed to remove document from storage; metadata restored safely',
      500,
      'STORAGE_DELETE_FAILED'
    );
  }

  // Phase 3: Remove metadata record; keep pending_delete state if DB deletion fails so stale metadata is never served
  try {
    await FileRecord.deleteOne({ _id: doc._id });
  } catch (dbError) {
    const safeReason = sanitizeDeleteErrorMessage(dbError);
    await FileRecord.updateOne(
      { _id: doc._id },
      { $set: { status: 'pending_delete', deleteError: safeReason } }
    ).catch(() => {});

    await recordAuditLog({
      actor: user,
      action: 'file.delete',
      entityType: 'File',
      entityId: doc._id.toString(),
      summary: `Removed storage object for '${doc.title}', but metadata purge failed`,
      metadata: {
        title: doc.title,
        category: doc.category,
        ownerType: doc.ownerType,
        stage: 'metadata_delete',
        reason: safeReason
      },
      status: 'failure',
      req
    });

    throw new AppError(
      'Document removed from storage, but metadata cleanup failed and awaits reconciliation',
      500,
      'METADATA_DELETE_FAILED'
    );
  }

  await recordAuditLog({
    actor: user,
    action: 'file.delete',
    entityType: 'File',
    entityId: doc._id.toString(),
    summary: `Deleted ${doc.category} document '${doc.title}'`,
    metadata: {
      title: doc.title,
      category: doc.category,
      ownerType: doc.ownerType
    },
    status: 'success',
    req
  });

  return { deletedId: doc._id.toString() };
}

export async function reconcilePendingFileDeletions() {
  const pendingDocs = await FileRecord.find({ status: 'pending_delete' }).select('+storageKey').lean();
  let reconciledCount = 0;
  let failedCount = 0;

  for (const doc of pendingDocs) {
    try {
      const provider = getStorageProvider(doc.storageProvider);
      await provider.deleteFile({ storageKey: doc.storageKey });
      await FileRecord.deleteOne({ _id: doc._id });
      reconciledCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  return { reconciledCount, failedCount };
}
