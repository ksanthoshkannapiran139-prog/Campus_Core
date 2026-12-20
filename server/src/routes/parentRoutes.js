import { Router } from 'express';
import { parentController } from '../controllers/parentController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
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

router.get('/', authorize('super_admin', 'admin', 'principal', 'hod'), validateRequest(listParentsSchema), parentController.list);
router.get('/:id', authorize('super_admin', 'admin', 'principal', 'hod', 'parent'), validateRequest(peopleIdParamSchema), parentController.getById);
router.post('/', authorize('super_admin', 'admin'), validateRequest(createParentSchema), parentController.create);
router.patch('/:id', authorize('super_admin', 'admin'), validateRequest(updateParentSchema), parentController.update);
router.post('/:id/mappings', authorize('super_admin', 'admin'), validateRequest(addParentMappingSchema), parentController.addMapping);
router.patch('/:id/mappings/:mappingId/verify', authorize('super_admin', 'admin', 'principal'), validateRequest(verifyParentMappingSchema), parentController.verifyMapping);

export default router;
