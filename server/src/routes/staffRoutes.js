import { Router } from 'express';
import { staffController } from '../controllers/staffController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  createStaffSchema,
  csvImportSchema,
  listStaffSchema,
  peopleIdParamSchema,
  updateStaffSchema
} from '../validators/peopleValidator.js';

const router = Router();

router.use(authenticate);

router.get('/me', authorize('super_admin', 'admin', 'principal', 'hod', 'staff'), staffController.getMe);
router.get('/export', authorize('super_admin', 'admin', 'principal', 'hod'), validateRequest(listStaffSchema), staffController.exportCsv);
router.post('/import', authorize('super_admin', 'admin'), validateRequest(csvImportSchema), staffController.importCsv);

router.get('/', authorize('super_admin', 'admin', 'principal', 'hod'), validateRequest(listStaffSchema), staffController.list);
router.get('/:id', authorize('super_admin', 'admin', 'principal', 'hod', 'staff'), validateRequest(peopleIdParamSchema), staffController.getById);
router.post('/', authorize('super_admin', 'admin'), validateRequest(createStaffSchema), staffController.create);
router.patch('/:id', authorize('super_admin', 'admin', 'hod'), validateRequest(updateStaffSchema), staffController.update);

export default router;
