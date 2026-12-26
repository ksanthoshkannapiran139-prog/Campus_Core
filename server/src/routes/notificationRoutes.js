import { Router } from 'express';
import { notificationController } from '../controllers/notificationController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/userModel.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  listNotificationsSchema,
  notificationIdParamSchema
} from '../validators/notificationValidator.js';

const router = Router();

router.use(authenticate, authorize(...USER_ROLES));

router.get('/', validateRequest(listNotificationsSchema), notificationController.list);
router.get('/unread-count', notificationController.getUnreadCount);
router.patch('/read-all', notificationController.markAllRead);
router.patch('/:id/read', validateRequest(notificationIdParamSchema), notificationController.markRead);

export default router;
