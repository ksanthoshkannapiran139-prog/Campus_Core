import { Router } from 'express';
import { fileController } from '../controllers/fileController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { USER_ROLES } from '../models/userModel.js';
import { documentUploadMiddleware } from '../utils/fileSecurityUtils.js';
import {
  fileIdParamSchema,
  listFilesSchema,
  uploadFileSchema
} from '../validators/fileValidator.js';

const router = Router();

router.use(authenticate, authorize(...USER_ROLES));

router.get('/', validateRequest(listFilesSchema), fileController.list);
router.post(
  '/',
  authorize('super_admin', 'admin', 'hod', 'staff', 'student'),
  documentUploadMiddleware('file'),
  validateRequest(uploadFileSchema),
  fileController.upload
);
router.get('/:id', validateRequest(fileIdParamSchema), fileController.getById);
router.get('/:id/download', validateRequest(fileIdParamSchema), fileController.download);
router.delete(
  '/:id',
  authorize('super_admin', 'admin', 'hod', 'staff', 'student'),
  validateRequest(fileIdParamSchema),
  fileController.remove
);

export default router;
