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

  const tokenHash = hashToken(token);
  const record = await RefreshToken.findOne({ tokenHash, revokedAt: null }).populate('user');

  if (!record || record.expiresAt <= new Date()) {
    throw new AppError('Refresh session is invalid or expired', 401, 'UNAUTHENTICATED');
  }

  if (!record.user || !record.user.isActive) {
    throw new AppError('User account is unavailable', 401, 'UNAUTHENTICATED');
  }

  const newRefreshToken = createRefreshToken();
  const newTokenHash = hashToken(newRefreshToken);

  record.revokedAt = new Date();
  record.replacedByTokenHash = newTokenHash;
  await record.save();

  await RefreshToken.create({
    user: record.user._id,
    tokenHash: newTokenHash,
    expiresAt: getRefreshExpiry(),
    family: record.family
  });

  return {
    user: toSafeUser(record.user),
    accessToken: createAccessToken(record.user),
    refreshToken: newRefreshToken
  };
}

export async function revokeRefreshToken(token) {
  if (!token) return;
  await RefreshToken.updateMany(
    { tokenHash: hashToken(token), revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}
