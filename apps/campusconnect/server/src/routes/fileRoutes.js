import { Router } from 'express';
import { downloadAttachment } from '../controllers/fileController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { attachmentIdParamSchema } from '../validators/fileValidator.js';

const router = Router();

router.use(authenticate);
router.get('/:id/download', validateRequest(attachmentIdParamSchema), downloadAttachment);

export default router;
