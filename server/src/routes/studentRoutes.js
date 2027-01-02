import { Router } from 'express';
import { studentController } from '../controllers/studentController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { excelUploadMiddleware } from '../utils/excelMarksUtils.js';
import {
  attachStudentProfileSchema,
  createStudentSchema,
  csvImportSchema,
  listStudentsSchema,
  peopleIdParamSchema,
  updateStudentSchema
} from '../validators/peopleValidator.js';

const router = Router();

router.use(authenticate);

router.get('/me', authorize('student'), studentController.getMe);
router.get('/export', authorize('super_admin', 'admin', 'hod'), validateRequest(listStudentsSchema), studentController.exportCsv);
router.post('/import', authorize('super_admin', 'admin'), validateRequest(csvImportSchema), studentController.importCsv);
router.get('/import/template', authorize('super_admin', 'admin'), studentController.downloadImportTemplate);
router.post(
  '/import/preview',
  authorize('super_admin', 'admin'),
  excelUploadMiddleware('file'),
  studentController.previewExcelImport
);
router.post(
  '/import/confirm',
  authorize('super_admin', 'admin'),
  excelUploadMiddleware('file'),
  studentController.confirmExcelImport
);

router.get('/', authorize('super_admin', 'admin', 'hod', 'staff', 'student', 'parent'), validateRequest(listStudentsSchema), studentController.list);
router.post('/attach', authorize('super_admin', 'admin'), validateRequest(attachStudentProfileSchema), studentController.attach);
router.get('/:id', authorize('super_admin', 'admin', 'hod', 'staff', 'student', 'parent'), validateRequest(peopleIdParamSchema), studentController.getById);
router.post('/', authorize('super_admin', 'admin'), validateRequest(createStudentSchema), studentController.create);
router.patch('/:id', authorize('super_admin', 'admin', 'hod'), validateRequest(updateStudentSchema), studentController.update);

export default router;
