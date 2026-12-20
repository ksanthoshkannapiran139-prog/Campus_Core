import { Router } from 'express';
import { resultController } from '../controllers/resultController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { USER_ROLES } from '../models/userModel.js';
import { excelUploadMiddleware } from '../utils/excelMarksUtils.js';
import {
  excelImportConfirmSchema,
  excelImportPreviewSchema,
  listResultsSchema,
  manualMarksEntrySchema,
  marksTemplateQuerySchema,
  publishExamResultsSchema
} from '../validators/academicManagementValidator.js';

const router = Router();

router.use(authenticate);

router.get('/me', authorize('student', 'parent'), validateRequest(listResultsSchema), resultController.getMe);
router.get('/', authorize(...USER_ROLES), validateRequest(listResultsSchema), resultController.list);

router.get(
  '/marks/template',
  authorize('super_admin', 'admin', 'hod', 'staff'),
  validateRequest(marksTemplateQuerySchema),
  resultController.downloadTemplate
);
router.post(
  '/marks',
  authorize('super_admin', 'admin', 'hod', 'staff'),
  validateRequest(manualMarksEntrySchema),
  resultController.enterMarks
);
router.post(
  '/marks/import/preview',
  authorize('super_admin', 'admin', 'hod', 'staff'),
  excelUploadMiddleware('file'),
  validateRequest(excelImportPreviewSchema),
  resultController.previewImport
);
router.post(
  '/marks/import/confirm',
  authorize('super_admin', 'admin', 'hod', 'staff'),
  excelUploadMiddleware('file'),
  validateRequest(excelImportConfirmSchema),
  resultController.confirmImport
);

router.patch(
  '/examinations/:examId/publish',
  authorize('super_admin', 'admin', 'principal', 'hod'),
  validateRequest(publishExamResultsSchema),
  resultController.publish
);

export default router;
