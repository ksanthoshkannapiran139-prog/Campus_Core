import { Router } from 'express';
import { parentController } from '../controllers/parentController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { excelUploadMiddleware } from '../utils/excelMarksUtils.js';
import {
  addParentMappingSchema,
  createParentSchema,
  listParentsSchema,
  peopleIdParamSchema,
  updateParentSchema,
  verifyParentMappingSchema
} from '../validators/peopleValidator.js';

const router = Router();

router.use(authenticate);

router.get('/me/students', authorize('parent'), parentController.getMyStudents);
router.get('/import/template', authorize('super_admin', 'admin'), parentController.downloadImportTemplate);
router.post(
  '/import/preview',
  authorize('super_admin', 'admin'),
  excelUploadMiddleware('file'),
  parentController.previewExcelImport
);
router.post(
  '/import/confirm',
  authorize('super_admin', 'admin'),
  excelUploadMiddleware('file'),
  parentController.confirmExcelImport
);

router.get('/', authorize('super_admin', 'admin', 'hod'), validateRequest(listParentsSchema), parentController.list);
router.get('/:id', authorize('super_admin', 'admin', 'hod', 'parent'), validateRequest(peopleIdParamSchema), parentController.getById);
router.post('/', authorize('super_admin', 'admin'), validateRequest(createParentSchema), parentController.create);
router.patch('/:id', authorize('super_admin', 'admin'), validateRequest(updateParentSchema), parentController.update);
router.post('/:id/mappings', authorize('super_admin', 'admin'), validateRequest(addParentMappingSchema), parentController.addMapping);
router.patch('/:id/mappings/:mappingId/verify', authorize('super_admin', 'admin'), validateRequest(verifyParentMappingSchema), parentController.verifyMapping);

export default router;
