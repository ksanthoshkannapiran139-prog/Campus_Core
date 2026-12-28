import { asyncHandler } from '../utils/asyncHandler.js';
import {
  exchangeCampusCoreCredential,
  getUserPreferences,
  revokeCampusConnectSession,
  rotateCampusConnectSession,
  toSafeUser,
  updateUserPreferences
} from '../services/authService.js';
import { cleanupActiveCallsForUser } from '../services/callService.js';
import { authenticateTokenString } from '../middleware/authMiddleware.js';

function resolveCcCookiePath(req) {
  if (process.env.CC_COOKIE_PATH) {
    return process.env.CC_COOKIE_PATH;
  }
  const proxyPrefix = String(req?.headers?.['x-cc-proxy-prefix'] || '').trim();
  if (proxyPrefix === '/campusconnect') {
    return '/campusconnect/api/auth';
  }
  return '/api/auth';
}

function ccRefreshCookieOptions(req) {
  const isProxiedSameOrigin = String(req?.headers?.['x-cc-proxy-prefix'] || '').trim() === '/campusconnect';
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.CC_COOKIE_SAMESITE || (isProxiedSameOrigin ? 'lax' : process.env.NODE_ENV === 'production' ? 'none' : 'lax'),
    path: resolveCcCookiePath(req),
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
}

export const exchange = asyncHandler(async (req, res) => {
  const authorization = req.headers.authorization;
  const bearerToken = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : null;
  const handoffCode = req.validated?.body?.handoffCode || null;

  const result = await exchangeCampusCoreCredential({
    handoffCode,
    bearerToken,
    req
  });

  res.cookie('ccRefreshToken', result.ccRefreshToken, ccRefreshCookieOptions(req));

  res.status(200).json({
    success: true,
    message: 'CampusConnect session established',
    data: {
      user: result.user,
      accessToken: result.accessToken
    }
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const result = await rotateCampusConnectSession(req.cookies?.ccRefreshToken);
  res.cookie('ccRefreshToken', result.ccRefreshToken, ccRefreshCookieOptions(req));

  res.status(200).json({
    success: true,
    message: 'CampusConnect session refreshed',
    data: {
      user: result.user,
      accessToken: result.accessToken
    }
  });
});

export const logout = asyncHandler(async (req, res) => {
  await revokeCampusConnectSession(req.cookies?.ccRefreshToken);

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const user = await authenticateTokenString(authHeader.slice(7).trim()).catch(() => null);
    if (user) {
      const finalized = await cleanupActiveCallsForUser(user, 'logout');
      const io = req.app.get('io');
      if (io) {
        for (const sess of finalized) {
          if (!sess) continue;
          const cId = sess.caller?._id?.toString() || sess.caller?.toString();
          const rId = sess.callee?._id?.toString() || sess.callee?.toString();
          if (cId) io.to(`user:${cId}`).emit('call:ended', { callSession: sess });
          if (rId) io.to(`user:${rId}`).emit('call:ended', { callSession: sess });
        }
      }
    }
  }

  res.clearCookie('ccRefreshToken', ccRefreshCookieOptions(req));

  res.status(200).json({
    success: true,
    message: 'Signed out from CampusConnect',
    data: null
  });
});

export const me = asyncHandler(async (req, res) => {
  const preferences = await getUserPreferences(req.user._id);
  res.status(200).json({
    success: true,
    message: 'Authenticated CampusConnect profile',
    data: {
      user: toSafeUser(req.user),
      preferences
    }
  });
});

export const updatePreferences = asyncHandler(async (req, res) => {
  const preferences = await updateUserPreferences(req.user._id, req.validated.body);
  res.status(200).json({
    success: true,
    message: 'Communication preferences updated',
    data: { preferences }
  });
});
