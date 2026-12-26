import mongoose from 'mongoose';
import { AcademicEvent } from '../models/academicEventModel.js';
import { Attendance } from '../models/attendanceModel.js';
import { AuditLog } from '../models/auditLogModel.js';
import { Examination } from '../models/examinationModel.js';
import { FeeInvoice } from '../models/feeInvoiceModel.js';
import { FeeStructure } from '../models/feeStructureModel.js';
import { FileRecord } from '../models/fileModel.js';
import { Notification } from '../models/notificationModel.js';
import { Parent } from '../models/parentModel.js';
import { RefreshToken } from '../models/refreshTokenModel.js';
import { Result } from '../models/resultModel.js';
import { Staff } from '../models/staffModel.js';
import { Student } from '../models/studentModel.js';
import { User, USER_ROLES } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import { escapeRegex } from '../utils/pagination.js';
import { findOrFail, listPaginated, rethrowDuplicateError } from '../utils/mongooseUtils.js';
import { toSafeUser } from './authService.js';
import { recordAuditLog } from './auditService.js';

const SUPER_ADMIN_MANAGED_ROLES = new Set(USER_ROLES);
const ADMIN_MANAGED_ROLES = new Set(['hod', 'staff', 'student', 'parent']);
const ELEVATED_ROLES = new Set(['super_admin', 'admin']);

function assertCanAssignRole(actorRole, targetRole) {
  if (actorRole === 'super_admin' && SUPER_ADMIN_MANAGED_ROLES.has(targetRole)) {
    return;
  }
  if (actorRole === 'admin' && ADMIN_MANAGED_ROLES.has(targetRole)) {
    return;
  }
  throw new AppError(
    `Role '${actorRole}' is not authorized to assign role '${targetRole}'`,
    403,
    'FORBIDDEN'
  );
}

function assertCanManageTargetUser(actor, targetUser, updates = {}) {
  const actorId = actor._id?.toString() || actor.id?.toString();
  const targetId = targetUser._id?.toString();

  if (actor.role === 'admin' && ELEVATED_ROLES.has(targetUser.role)) {
    throw new AppError(
      'College Administrators cannot modify Super Admin or Admin accounts',
      403,
      'FORBIDDEN'
    );
  }

  if (updates.role !== undefined) {
    assertCanAssignRole(actor.role, updates.role);
  }

  if (actorId === targetId) {
    if (updates.isActive === false) {
      throw new AppError('You cannot deactivate your own active account', 400, 'VALIDATION_ERROR');
    }
    if (updates.role !== undefined && updates.role !== targetUser.role) {
      throw new AppError('You cannot change your own role', 400, 'VALIDATION_ERROR');
    }
  }
}

async function assertNotRemovingLastSuperAdmin(targetUser, updates) {
  const wouldDeactivate = targetUser.role === 'super_admin' && updates.isActive === false;
  const wouldDemote = targetUser.role === 'super_admin' && updates.role && updates.role !== 'super_admin';
  if (!wouldDeactivate && !wouldDemote) return;

  const activeSuperAdminCount = await User.countDocuments({
    role: 'super_admin',
    isActive: true,
    _id: { $ne: targetUser._id }
  });
  if (activeSuperAdminCount === 0) {
    throw new AppError(
      'Cannot deactivate or demote the only remaining active Super Administrator',
      409,
      'LAST_SUPER_ADMIN'
    );
  }
}

async function revokeUserRefreshTokens(userId) {
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function listUsers(query = {}) {
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true';
  }
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const result = await listPaginated(User, filter, query, {
    sort: { createdAt: -1 }
  });
  return {
    ...result,
    items: result.items.map((u) => toSafeUser(u))
  };
}

export async function getUserById(id) {
  const user = await findOrFail(User, id, 'User');
  return toSafeUser(user);
}

export async function createManagedUser(payload, actor, req) {
  assertCanAssignRole(actor.role, payload.role);

  const normalizedEmail = payload.email.toLowerCase();
  const exists = await User.exists({ email: normalizedEmail });
  if (exists) {
    throw new AppError('A user with this email already exists', 409, 'DUPLICATE_RESOURCE');
  }

  const user = new User({
    name: payload.name,
    email: normalizedEmail,
    role: payload.role,
    isActive: payload.isActive ?? true
  });
  await user.setPassword(payload.password);

  try {
    await user.save();
  } catch (error) {
    rethrowDuplicateError(error, 'A user with this email already exists');
  }

  await recordAuditLog({
    actor,
    action: 'user.create',
    entityType: 'User',
    entityId: user._id.toString(),
    summary: `Created ${user.role} account for ${user.email}`,
    metadata: { targetEmail: user.email, role: user.role, isActive: user.isActive },
    req
  });

  return toSafeUser(user);
}

export async function updateManagedUser(id, payload, actor, req) {
  const targetUser = await findOrFail(User, id, 'User');
  assertCanManageTargetUser(actor, targetUser, payload);
  await assertNotRemovingLastSuperAdmin(targetUser, payload);

  const previousState = {
    name: targetUser.name,
    role: targetUser.role,
    isActive: targetUser.isActive
  };

  if (payload.name !== undefined) targetUser.name = payload.name;
  if (payload.role !== undefined) targetUser.role = payload.role;
  if (payload.isActive !== undefined) targetUser.isActive = payload.isActive;

  await targetUser.save();

  if (payload.isActive === false || (payload.role !== undefined && payload.role !== previousState.role)) {
    await revokeUserRefreshTokens(targetUser._id);
  }

  const action =
    payload.isActive !== undefined && payload.isActive !== previousState.isActive
      ? 'user.status_change'
      : 'user.update';

  await recordAuditLog({
    actor,
    action,
    entityType: 'User',
    entityId: targetUser._id.toString(),
    summary:
      action === 'user.status_change'
        ? `${targetUser.isActive ? 'Activated' : 'Deactivated'} user account ${targetUser.email}`
        : `Updated user account ${targetUser.email}`,
    metadata: {
      targetEmail: targetUser.email,
      previous: previousState,
      current: { name: targetUser.name, role: targetUser.role, isActive: targetUser.isActive }
    },
    req
  });

  return toSafeUser(targetUser);
}

export async function setUserActiveStatus(id, isActive, actor, req) {
  return updateManagedUser(id, { isActive }, actor, req);
}

async function existsIfAvailable(Model, filter) {
  if (mongoose.connection.readyState !== 1 && Model.exists === mongoose.Model.exists) {
    return false;
  }
  return Boolean(await Model.exists(filter));
}

export async function findUserProtectedReferences(userId) {
  const checks = await Promise.all([
    existsIfAvailable(Student, { user: userId }).then((hit) => (hit ? 'Student profile' : null)),
    existsIfAvailable(Staff, { user: userId }).then((hit) => (hit ? 'Staff profile' : null)),
    existsIfAvailable(Parent, {
      $or: [{ user: userId }, { 'linkedStudents.verifiedBy': userId }]
    }).then((hit) => (hit ? 'Parent profile or verification records' : null)),
    existsIfAvailable(Attendance, {
      $or: [{ markedBy: userId }, { lockedBy: userId }]
    }).then((hit) => (hit ? 'Attendance records' : null)),
    existsIfAvailable(Examination, { createdBy: userId }).then((hit) =>
      hit ? 'Examination records' : null
    ),
    existsIfAvailable(Result, {
      $or: [
        { 'subjectResults.assessments.cia1.enteredBy': userId },
        { 'subjectResults.assessments.cia2.enteredBy': userId },
        { 'subjectResults.assessments.endSemester.enteredBy': userId },
        { 'subjectResults.assessments.modelPractical.enteredBy': userId },
        { 'subjectResults.assessments.mainPractical.enteredBy': userId },
        { 'subjectResults.auditHistory.performedBy': userId },
        { publishedBy: userId }
      ]
    }).then((hit) => (hit ? 'Examination results & marks audit history' : null)),
    existsIfAvailable(AcademicEvent, { createdBy: userId }).then((hit) =>
      hit ? 'Academic calendar events' : null
    ),
    existsIfAvailable(FeeStructure, { createdBy: userId }).then((hit) =>
      hit ? 'Fee structure records' : null
    ),
    existsIfAvailable(FeeInvoice, {
      $or: [{ issuedBy: userId }, { cancelledBy: userId }, { 'waivers.grantedBy': userId }]
    }).then((hit) => (hit ? 'Fee invoices & waivers' : null)),
    existsIfAvailable(FileRecord, { uploadedBy: userId }).then((hit) =>
      hit ? 'Uploaded documents' : null
    ),
    existsIfAvailable(Notification, { recipient: userId }).then((hit) =>
      hit ? 'Notification history' : null
    ),
    existsIfAvailable(AuditLog, { actor: userId }).then((hit) =>
      hit ? 'Audit log history' : null
    )
  ]);

  return checks.filter(Boolean);
}

export async function deleteManagedUser(id, actor, req) {
  const targetUser = await findOrFail(User, id, 'User');
  const actorId = actor._id?.toString() || actor.id?.toString();
  const targetId = targetUser._id?.toString();

  if (actorId === targetId) {
    throw new AppError('You cannot permanently delete your own active account', 400, 'VALIDATION_ERROR');
  }

  assertCanManageTargetUser(actor, targetUser);

  if (targetUser.role === 'super_admin' && targetUser.isActive) {
    const otherActiveSuperAdmins = await User.countDocuments({
      role: 'super_admin',
      isActive: true,
      _id: { $ne: targetUser._id }
    });
    if (otherActiveSuperAdmins === 0) {
      throw new AppError(
        'Cannot delete the only remaining active Super Administrator',
        409,
        'LAST_SUPER_ADMIN'
      );
    }
  }

  const protectedReferences = await findUserProtectedReferences(targetUser._id);
  if (protectedReferences.length > 0) {
    await recordAuditLog({
      actor,
      action: 'user.delete',
      entityType: 'User',
      entityId: targetId,
      summary: `Blocked permanent deletion of ${targetUser.email} due to protected references`,
      metadata: {
        targetEmail: targetUser.email,
        targetRole: targetUser.role,
        blockedBy: protectedReferences
      },
      status: 'failure',
      req
    });

    throw new AppError(
      `Cannot permanently delete user because protected records exist (${protectedReferences.join(', ')}). Use Deactivate instead to preserve institutional history.`,
      409,
      'USER_HAS_PROTECTED_REFERENCES'
    );
  }

  await revokeUserRefreshTokens(targetUser._id);
  if (mongoose.connection.readyState === 1 || RefreshToken.deleteMany !== mongoose.Model.deleteMany) {
    await RefreshToken.deleteMany({ user: targetUser._id });
  }

  await User.deleteOne({ _id: targetUser._id });

  await recordAuditLog({
    actor,
    action: 'user.delete',
    entityType: 'User',
    entityId: targetId,
    summary: `Permanently deleted unreferenced ${targetUser.role} account ${targetUser.email}`,
    metadata: {
      deletedUserId: targetId,
      deletedEmail: targetUser.email,
      deletedRole: targetUser.role
    },
    status: 'success',
    req
  });

  return { deletedId: targetId };
}
