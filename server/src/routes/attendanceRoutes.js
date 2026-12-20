import { Router } from 'express';
import { attendanceController } from '../controllers/attendanceController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { USER_ROLES } from '../models/userModel.js';
import {
  attendanceSummarySchema,
  createAttendanceSchema,
  listAttendanceSchema,
  lockAttendanceSchema,
  updateAttendanceSchema
} from '../validators/academicManagementValidator.js';

const router = Router();

router.use(authenticate);

router.get('/summary', authorize(...USER_ROLES), validateRequest(attendanceSummarySchema), attendanceController.summary);
router.get('/', authorize(...USER_ROLES), validateRequest(listAttendanceSchema), attendanceController.list);
router.post('/', authorize('super_admin', 'admin', 'hod', 'staff'), validateRequest(createAttendanceSchema), attendanceController.create);
router.patch('/:id/lock', authorize('super_admin', 'admin', 'principal'), validateRequest(lockAttendanceSchema), attendanceController.lock);
router.patch('/:id', authorize('super_admin', 'admin', 'hod', 'staff'), validateRequest(updateAttendanceSchema), attendanceController.update);

export default router;
