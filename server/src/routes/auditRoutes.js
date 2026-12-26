import { Router } from 'express';
import { getAuditLogs } from '../controllers/auditController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { listAuditLogsSchema } from '../validators/auditValidator.js';

const router = Router();

router.use(authenticate, authorize('super_admin', 'admin'));

// Read-only routes preserve audit log immutability through application APIs
router.get('/', validateRequest(listAuditLogsSchema), getAuditLogs);

export default router;
