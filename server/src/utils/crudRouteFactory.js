import { Router } from 'express';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { USER_ROLES } from '../models/userModel.js';

export function createCrudRouter({
  controller,
  listSchema,
  idSchema,
  createSchema,
  updateSchema,
  readRoles = USER_ROLES,
  writeRoles = ['super_admin', 'admin'],
  deleteRoles = ['super_admin', 'admin']
}) {
  const router = Router();

  router.use(authenticate);

  router.get('/', authorize(...readRoles), validateRequest(listSchema), controller.list);
  router.get('/:id', authorize(...readRoles), validateRequest(idSchema), controller.getById);
  router.post('/', authorize(...writeRoles), validateRequest(createSchema), controller.create);
  router.patch('/:id', authorize(...writeRoles), validateRequest(updateSchema), controller.update);
  router.delete('/:id', authorize(...deleteRoles), validateRequest(idSchema), controller.remove);

  return router;
}
