import crypto from 'crypto';
import mongoose from 'mongoose';
import { CcAuthHandoff } from '../models/ccAuthHandoffModel.js';
import { CcSession } from '../models/ccSessionModel.js';
import { CcUserPreference } from '../models/ccUserPreferenceModel.js';
import { User, USER_ROLES } from '../models/campusCoreModels.js';
import { AppError } from '../utils/appError.js';
import {
  createCampusConnectAccessToken,
  createOpaqueToken,
  hashToken,
  verifyCampusAccessToken
} from '../utils/tokenUtils.js';
import { recordAuditLog } from './auditService.js';

function getSessionExpiry() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d;
}

export function toSafeUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt || null
  };
}

async function issueCampusConnectSession(user) {
  const accessToken = createCampusConnectAccessToken(user);
  const ccRefreshToken = createOpaqueToken(48);
  const family = crypto.randomUUID();

  await CcSession.create({
    user: user._id,
    tokenHash: hashToken(ccRefreshToken),
    family,
    expiresAt: getSessionExpiry()
  });

  return { user: toSafeUser(user), accessToken, ccRefreshToken };
}

export async function exchangeCampusCoreCredential({ handoffCode, bearerToken, req }) {
  let user = null;
  let method = '';

  if (handoffCode) {
    method = 'handoff';
    const now = new Date();
    const codeHash = hashToken(handoffCode.trim());
    const claimed = await CcAuthHandoff.findOneAndUpdate(
      { codeHash, consumedAt: null, expiresAt: { $gt: now } },
      { $set: { consumedAt: now } },
      { new: false }
    );

    if (!claimed) {
      throw new AppError('CampusConnect sign-in handoff is invalid or expired', 401, 'UNAUTHENTICATED');
    }

    user = await User.findOne({ _id: claimed.user, isActive: true })
      .select('_id name email role isActive lastLoginAt')
      .lean();
  } else if (bearerToken) {
    method = 'bearer_exchange';
    let payload;
    try {
      payload = verifyCampusAccessToken(bearerToken.trim());
    } catch {
      throw new AppError('CampusCore access token is invalid or expired', 401, 'UNAUTHENTICATED');
    }
    if (!payload?.sub || !payload?.role) {
      throw new AppError('Access token missing required identity claims', 401, 'UNAUTHENTICATED');
    }
    user = await User.findOne({ _id: payload.sub, isActive: true })
      .select('_id name email role isActive lastLoginAt')
      .lean();
  } else {
    throw new AppError('A CampusCore handoff code or access token is required', 400, 'VALIDATION_ERROR');
  }

  if (!user) {
    throw new AppError('User account is disabled or unavailable', 401, 'UNAUTHENTICATED');
  }

  if (!USER_ROLES.includes(user.role)) {
    throw new AppError(
      'This account role has been discontinued and cannot access CampusConnect',
      403,
      'ROLE_DISCONTINUED'
    );
  }

  const session = await issueCampusConnectSession(user);

  await recordAuditLog({
    actor: user,
    action: 'campusconnect.auth.exchange',
    entityType: 'User',
    entityId: user._id.toString(),
    summary: `Issued CampusConnect session via ${method} for ${user.email}`,
    status: 'success',
    req
  });

  return session;
}

export async function rotateCampusConnectSession(rawToken) {
  if (!rawToken) {
    throw new AppError('CampusConnect session is missing', 401, 'UNAUTHENTICATED');
  }

  const now = new Date();
  const tokenHash = hashToken(rawToken);
  const nextRefreshToken = createOpaqueToken(48);
  const nextHash = hashToken(nextRefreshToken);

  const claimed = await CcSession.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now, replacedByTokenHash: nextHash } },
    { new: false }
  );

  if (!claimed) {
    const existing = await CcSession.findOne({ tokenHash }).lean();
    if (existing?.revokedAt) {
      await CcSession.updateMany(
        { family: existing.family, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }
    throw new AppError('CampusConnect session is invalid or expired', 401, 'UNAUTHENTICATED');
  }

  const user = await User.findOne({ _id: claimed.user, isActive: true })
    .select('_id name email role isActive lastLoginAt')
    .lean();

  if (!user || !USER_ROLES.includes(user.role)) {
    throw new AppError('User account is disabled or unavailable', 401, 'UNAUTHENTICATED');
  }

  await CcSession.create({
    user: user._id,
    tokenHash: nextHash,
    family: claimed.family,
    expiresAt: getSessionExpiry()
  });

  return {
    user: toSafeUser(user),
    accessToken: createCampusConnectAccessToken(user),
    ccRefreshToken: nextRefreshToken
  };
}

export async function revokeCampusConnectSession(rawToken) {
  if (!rawToken) return;
  await CcSession.updateOne(
    { tokenHash: hashToken(rawToken), revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function getUserPreferences(userId) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw new AppError('Invalid user id', 400, 'VALIDATION_ERROR');
  }
  const prefs = await CcUserPreference.findOne({ user: userId }).lean();
  return {
    muteNotifications: Boolean(prefs?.muteNotifications),
    showReadReceipts: prefs?.showReadReceipts !== undefined ? Boolean(prefs.showReadReceipts) : true,
    showOnlineStatus: prefs?.showOnlineStatus !== undefined ? Boolean(prefs.showOnlineStatus) : true,
    desktopAlerts: prefs?.desktopAlerts !== undefined ? Boolean(prefs.desktopAlerts) : true
  };
}

export async function updateUserPreferences(userId, updates) {
  const updated = await CcUserPreference.findOneAndUpdate(
    { user: userId },
    { $set: updates },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();

  return {
    muteNotifications: Boolean(updated.muteNotifications),
    showReadReceipts: Boolean(updated.showReadReceipts),
    showOnlineStatus: Boolean(updated.showOnlineStatus),
    desktopAlerts: Boolean(updated.desktopAlerts)
  };
}
