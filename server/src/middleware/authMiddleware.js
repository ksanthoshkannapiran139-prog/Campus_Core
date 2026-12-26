import { AppError } from '../utils/appError.js';
import { verifyAccessToken } from '../utils/tokenUtils.js';
import { User, USER_ROLES } from '../models/userModel.js';

export async function authenticate(req, res, next) {
  try {
    const authorization = req.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new AppError('Authentication required', 401, 'UNAUTHENTICATED');
    }

    const payload = verifyAccessToken(authorization.slice(7));
    const user = await User.findOne({ _id: payload.sub, isActive: true }).select('-passwordHash');

    if (!user) {
      throw new AppError('User account is unavailable', 401, 'UNAUTHENTICATED');
    }

    if (!USER_ROLES.includes(user.role)) {
      throw new AppError(
        'This account role has been discontinued and cannot access CampusCore',
        403,
        'ROLE_DISCONTINUED'
      );
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return next(new AppError('Access token is invalid or expired', 401, 'UNAUTHENTICATED'));
    }
    next(error);
  }
}

export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action', 403, 'FORBIDDEN'));
    }
    next();
  };
}
