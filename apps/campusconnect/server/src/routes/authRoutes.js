import { Router } from 'express';
import { exchange, logout, me, refresh, updatePreferences } from '../controllers/authController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { exchangeTokenSchema, updatePreferencesSchema } from '../validators/authValidator.js';

const router = Router();

router.post('/exchange', validateRequest(exchangeTokenSchema), exchange);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.get('/me', authenticate, me);
router.patch('/preferences', authenticate, validateRequest(updatePreferencesSchema), updatePreferences);

export default router;
