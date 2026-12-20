import { Router } from 'express';
import { studentController } from '../controllers/studentController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  createStudentSchema,
  csvImportSchema,
  listStudentsSchema,
  peopleIdParamSchema,
  updateStudentSchema
} from '../validators/peopleValidator.js';

const router = Router();

router.use(authenticate);

router.get('/me', authorize('student'), studentController.getMe);
router.get('/export', authorize('super_admin', 'admin', 'principal', 'hod'), validateRequest(listStudentsSchema), studentController.exportCsv);
router.post('/import', authorize('super_admin', 'admin'), validateRequest(csvImportSchema), studentController.importCsv);

router.get('/', authorize('super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent'), validateRequest(listStudentsSchema), studentController.list);
router.get('/:id', authorize('super_admin', 'admin', 'principal', 'hod', 'staff', 'student', 'parent'), validateRequest(peopleIdParamSchema), studentController.getById);
router.post('/', authorize('super_admin', 'admin'), validateRequest(createStudentSchema), studentController.create);
router.patch('/:id', authorize('super_admin', 'admin', 'hod'), validateRequest(updateStudentSchema), studentController.update);

export default router;
