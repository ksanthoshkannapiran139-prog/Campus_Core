import crypto from 'crypto';
import { User } from '../models/userModel.js';
import { RefreshToken } from '../models/refreshTokenModel.js';
import { AppError } from '../utils/appError.js';
import { createAccessToken, createRefreshToken, hashToken } from '../utils/tokenUtils.js';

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
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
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

  if (!claimed.user || !claimed.user.isActive) {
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
