import { Router } from 'express';
import { dashboardController } from '../controllers/dashboardController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { USER_ROLES } from '../models/userModel.js';
import { superAdminAnalyticsSchema } from '../validators/dashboardValidator.js';

const router = Router();

router.use(authenticate);
router.get('/summary', authorize(...USER_ROLES), dashboardController.summary);
router.get(
  '/super-admin/analytics',
  authorize('super_admin'),
  validateRequest(superAdminAnalyticsSchema),
  dashboardController.superAdminAnalytics
);

export default router;
