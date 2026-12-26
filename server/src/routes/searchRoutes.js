import { Router } from 'express';
import { searchController } from '../controllers/searchController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { USER_ROLES } from '../models/userModel.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { globalSearchSchema } from '../validators/searchValidator.js';

const router = Router();

router.use(authenticate, authorize(...USER_ROLES));
router.get('/', validateRequest(globalSearchSchema), searchController.search);

export default router;
