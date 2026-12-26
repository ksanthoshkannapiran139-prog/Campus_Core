import { Router } from 'express';
import {
  createUser,
  deleteUser,
  getUser,
  getUsers,
  updateUser,
  updateUserStatus
} from '../controllers/userController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  createUserSchema,
  getUserByIdSchema,
  listUsersSchema,
  updateUserSchema,
  updateUserStatusSchema
} from '../validators/userValidator.js';

const router = Router();

router.use(authenticate);

router.get('/', authorize('super_admin', 'admin'), validateRequest(listUsersSchema), getUsers);
router.get('/:id', authorize('super_admin', 'admin'), validateRequest(getUserByIdSchema), getUser);
router.post('/', authorize('super_admin', 'admin'), validateRequest(createUserSchema), createUser);
router.patch('/:id', authorize('super_admin', 'admin'), validateRequest(updateUserSchema), updateUser);
router.patch('/:id/status', authorize('super_admin', 'admin'), validateRequest(updateUserStatusSchema), updateUserStatus);
router.delete('/:id', authorize('super_admin', 'admin'), validateRequest(getUserByIdSchema), deleteUser);

export default router;
