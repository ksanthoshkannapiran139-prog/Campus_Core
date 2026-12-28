import { asyncHandler } from '../utils/asyncHandler.js';
import {
  changeOwnPassword,
  createCampusConnectHandoff,
  loginWithPassword,
  revokeRefreshToken,
  rotateRefreshToken,
  toSafeUser,
  updateOwnProfile
} from '../services/authService.js';

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/api/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
}

function setRefreshCookie(res, refreshToken) {
  res.cookie('refreshToken', refreshToken, refreshCookieOptions());
}

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.validated.body;
  const result = await loginWithPassword(email, password, req);
  setRefreshCookie(res, result.refreshToken);

  res.status(200).json({
    success: true,
    message: 'Login successful',
    data: { user: result.user, accessToken: result.accessToken }
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const result = await rotateRefreshToken(req.cookies.refreshToken);
  setRefreshCookie(res, result.refreshToken);

  res.status(200).json({
    success: true,
    message: 'Session refreshed',
    data: { user: result.user, accessToken: result.accessToken }
  });
});

export const logout = asyncHandler(async (req, res) => {
  await revokeRefreshToken(req.cookies.refreshToken);
  res.clearCookie('refreshToken', refreshCookieOptions());

  res.status(200).json({
    success: true,
    message: 'Logout successful',
    data: null
  });
});

export const getProfile = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Profile retrieved',
    data: { user: toSafeUser(req.user) }
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const user = await updateOwnProfile(req.user._id, req.validated.body, req);
  res.status(200).json({
    success: true,
    message: 'Profile updated',
    data: { user }
  });
});

export const changePassword = asyncHandler(async (req, res) => {
  const outcome = await changeOwnPassword(req.user._id, req.validated.body, req);
  res.status(200).json({
    success: true,
    message: outcome.message,
    data: null
  });
});

export const issueCampusConnectHandoff = asyncHandler(async (req, res) => {
  const handoff = await createCampusConnectHandoff(req.user, req);
  res.status(201).json({
    success: true,
    message: 'CampusConnect SSO handoff created',
    data: handoff
  });
});
