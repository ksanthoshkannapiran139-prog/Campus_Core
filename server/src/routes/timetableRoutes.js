import { Router } from 'express';
import { timetableController } from '../controllers/timetableController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { USER_ROLES } from '../models/userModel.js';
import {
  createTimetableSchema,
  listTimetablesSchema,
  step3IdParamSchema,
  updateTimetableSchema
} from '../validators/academicManagementValidator.js';

const router = Router();

router.use(authenticate);

router.get('/my', authorize(...USER_ROLES), validateRequest(listTimetablesSchema), timetableController.getMy);
router.get('/', authorize(...USER_ROLES), validateRequest(listTimetablesSchema), timetableController.list);
router.post('/', authorize('super_admin', 'admin', 'hod'), validateRequest(createTimetableSchema), timetableController.create);
router.patch('/:id', authorize('super_admin', 'admin', 'hod'), validateRequest(updateTimetableSchema), timetableController.update);
router.delete('/:id', authorize('super_admin', 'admin', 'hod'), validateRequest(step3IdParamSchema), timetableController.remove);

export default router;
