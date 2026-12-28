import crypto from 'crypto';
import { User, USER_ROLES } from '../models/userModel.js';
import { RefreshToken } from '../models/refreshTokenModel.js';
import { CcAuthHandoff } from '../models/ccAuthHandoffModel.js';
import { AppError } from '../utils/appError.js';
import { createAccessToken, createRefreshToken, hashToken } from '../utils/tokenUtils.js';
import { recordAuditLog } from './auditService.js';

function getRefreshExpiry() {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7);
  return expiresAt;
}

export function toSafeUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt
  };
}

export async function loginWithPassword(email, password, requestContext) {
  const user = await User.findOne({ email: email.toLowerCase(), isActive: true }).select('+passwordHash');

  if (!user || !(await user.verifyPassword(password))) {
    await recordAuditLog({
      actor: user?._id || null,
      actorRole: user?.role || 'anonymous',
      actorEmail: email.toLowerCase(),
      action: 'auth.login',
      entityType: 'User',
      entityId: user?._id?.toString() || '',
      summary: `Failed login attempt for ${email.toLowerCase()}`,
      status: 'failure',
      req: requestContext
    });
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  if (!USER_ROLES.includes(user.role)) {
    await recordAuditLog({
      actor: user._id,
      actorRole: user.role,
      actorEmail: user.email,
      action: 'auth.login',
      entityType: 'User',
      entityId: user._id.toString(),
      summary: `Blocked login for discontinued role '${user.role}' (${user.email})`,
      status: 'failure',
      req: requestContext
    });
    throw new AppError(
      'This role has been discontinued and can no longer authenticate',
      403,
      'ROLE_DISCONTINUED'
    );
  }

  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = createAccessToken(user);
  const refreshToken = createRefreshToken();
  const family = crypto.randomUUID();

  await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: getRefreshExpiry(),
    family
  });

  await recordAuditLog({
    actor: user,
    action: 'auth.login',
    entityType: 'User',
    entityId: user._id.toString(),
    summary: `Successful login for ${user.email}`,
    status: 'success',
    req: requestContext
  });

  return { user: toSafeUser(user), accessToken, refreshToken };
}

export async function rotateRefreshToken(token) {
  if (!token) {
    throw new AppError('Refresh session is missing', 401, 'UNAUTHENTICATED');
  }

  const now = new Date();
  const tokenHash = hashToken(token);
  const newRefreshToken = createRefreshToken();
  const newTokenHash = hashToken(newRefreshToken);

  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now, replacedByTokenHash: newTokenHash } },
    { new: false }
  ).populate('user');

  if (!claimed) {
    const existing = await RefreshToken.findOne({ tokenHash });

    if (existing?.revokedAt) {
      await RefreshToken.updateMany(
        { family: existing.family, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    } else if (existing && existing.expiresAt <= now) {
      await RefreshToken.updateOne(
        { _id: existing._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }

    throw new AppError('Refresh session is invalid or expired', 401, 'UNAUTHENTICATED');
  }

  if (!claimed.user || !claimed.user.isActive || !USER_ROLES.includes(claimed.user.role)) {
    await RefreshToken.updateMany(
      { family: claimed.family, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    throw new AppError('User account is unavailable', 401, 'UNAUTHENTICATED');
  }

  await RefreshToken.create({
    user: claimed.user._id,
    tokenHash: newTokenHash,
    expiresAt: getRefreshExpiry(),
    family: claimed.family
  });

  return {
    user: toSafeUser(claimed.user),
    accessToken: createAccessToken(claimed.user),
    refreshToken: newRefreshToken
  };
}

export async function revokeRefreshToken(token) {
  if (!token) return;
  const now = new Date();
  const record = await RefreshToken.findOneAndUpdate(
    { tokenHash: hashToken(token), revokedAt: null },
    { $set: { revokedAt: now } }
  );

  if (record) {
    await RefreshToken.updateMany(
      { family: record.family, revokedAt: null },
      { $set: { revokedAt: now } }
    );
  }
}

export async function updateOwnProfile(userId, payload, req) {
  const user = await User.findOne({ _id: userId, isActive: true }).select('-passwordHash');
  if (!user) {
    throw new AppError('User account not found or inactive', 404, 'NOT_FOUND');
  }

  const previousName = user.name;
  user.name = payload.name;
  await user.save();

  await recordAuditLog({
    actor: user,
    action: 'auth.profile_update',
    entityType: 'User',
    entityId: user._id.toString(),
    summary: `Updated own profile name for ${user.email}`,
    metadata: { previousName, newName: user.name },
    req
  });

  return toSafeUser(user);
}

export async function changeOwnPassword(userId, { currentPassword, newPassword }, req) {
  const user = await User.findOne({ _id: userId, isActive: true }).select('+passwordHash');
  if (!user) {
    throw new AppError('User account not found or inactive', 404, 'NOT_FOUND');
  }

  const matches = await user.verifyPassword(currentPassword);
  if (!matches) {
    await recordAuditLog({
      actor: user,
      action: 'auth.password_change',
      entityType: 'User',
      entityId: user._id.toString(),
      summary: `Rejected password change due to incorrect current password for ${user.email}`,
      status: 'failure',
      req
    });
    throw new AppError('Current password is incorrect', 400, 'INVALID_CREDENTIALS');
  }

  await user.setPassword(newPassword);
  await user.save();

  await RefreshToken.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  await recordAuditLog({
    actor: user,
    action: 'auth.password_change',
    entityType: 'User',
    entityId: user._id.toString(),
    summary: `Password changed for ${user.email}; active refresh sessions revoked`,
    status: 'success',
    req
  });

  return { message: 'Password updated successfully' };
}

export async function createCampusConnectHandoff(user, req) {
  if (!user?._id || !user.isActive || !USER_ROLES.includes(user.role)) {
    throw new AppError('User account is not eligible for CampusConnect handoff', 403, 'FORBIDDEN');
  }

  const code = crypto.randomBytes(48).toString('hex');
  const expiresAt = new Date(Date.now() + 60 * 1000);

  await CcAuthHandoff.create({
    codeHash: hashToken(code),
    user: user._id,
    expiresAt
  });

  await recordAuditLog({
    actor: user,
    action: 'campusconnect.handoff_issued',
    entityType: 'User',
    entityId: user._id.toString(),
    summary: `Issued single-use CampusConnect SSO handoff for ${user.email}`,
    status: 'success',
    req
  });

  return { code, expiresInSeconds: 60 };
}
