import crypto from 'crypto';
import jwt from 'jsonwebtoken';

export const ACCEPTED_JWT_ISSUER = 'campuscore';
export const ACCEPTED_JWT_AUDIENCES = ['campuscore-web', 'campusconnect-web'];

export function createCampusConnectAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      app: 'campusconnect'
    },
    process.env.JWT_ACCESS_SECRET,
    {
      expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
      issuer: ACCEPTED_JWT_ISSUER,
      audience: 'campusconnect-web'
    }
  );
}

export function verifyCampusAccessToken(token) {
  return jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
    issuer: ACCEPTED_JWT_ISSUER,
    audience: ACCEPTED_JWT_AUDIENCES
  });
}

export function createOpaqueToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
