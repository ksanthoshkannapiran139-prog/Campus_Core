import { Router } from 'express';
import { login, logout, refresh, getProfile } from '../controllers/authController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { loginSchema, refreshSchema } from '../validators/authValidator.js';

const router = Router();

router.post('/login', validateRequest(loginSchema), login);
router.post('/refresh', validateRequest(refreshSchema), refresh);
router.post('/logout', logout);
router.get('/profile', authenticate, getProfile);

export default router;
