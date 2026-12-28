import { AppError } from '../utils/appError.js';
import { verifyCampusAccessToken } from '../utils/tokenUtils.js';
import { User, USER_ROLES } from '../models/campusCoreModels.js';

export async function authenticateTokenString(token) {
  if (!token || typeof token !== 'string') {
    throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
  }

  let payload;
  try {
    payload = verifyCampusAccessToken(token.trim());
  } catch {
    throw new AppError('Access token is invalid or expired', 401, 'UNAUTHENTICATED');
  }

  if (!payload?.sub || !payload?.role) {
    throw new AppError('Token payload missing required identity claims', 401, 'UNAUTHENTICATED');
  }

  const user = await User.findOne({ _id: payload.sub, isActive: true })
    .select('_id name email role isActive lastLoginAt')
    .lean();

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

  return user;
}

export async function authenticate(req, res, next) {
  try {
    const authorization = req.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
    }
    const token = authorization.slice(7).trim();
    req.user = await authenticateTokenString(token);
    return next();
  } catch (error) {
    return next(error);
  }
}

export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action', 403, 'FORBIDDEN'));
    }
    return next();
  };
}
