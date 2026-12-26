import { Router } from 'express';
import {
  changePassword,
  getProfile,
  login,
  logout,
  refresh,
  updateProfile
} from '../controllers/authController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  changePasswordSchema,
  loginSchema,
  refreshSchema,
  updateProfileSchema
} from '../validators/authValidator.js';

const router = Router();

router.post('/login', validateRequest(loginSchema), login);
router.post('/refresh', validateRequest(refreshSchema), refresh);
router.post('/logout', logout);
router.get('/profile', authenticate, getProfile);
router.patch('/profile', authenticate, validateRequest(updateProfileSchema), updateProfile);
router.post('/change-password', authenticate, validateRequest(changePasswordSchema), changePassword);

export default router;
