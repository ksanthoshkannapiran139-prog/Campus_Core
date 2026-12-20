import { Router } from 'express';
import { dashboardController } from '../controllers/dashboardController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/userModel.js';

const router = Router();

router.use(authenticate);
router.get('/summary', authorize(...USER_ROLES), dashboardController.summary);

export default router;
