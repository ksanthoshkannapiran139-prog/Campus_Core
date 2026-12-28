import { Router } from 'express';
import { deleteMsg, editMsg, markDelivered } from '../controllers/messageController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { editMessageSchema, messageIdParamSchema } from '../validators/messageValidator.js';

const router = Router();

router.use(authenticate);

router.post('/:id/delivered', validateRequest(messageIdParamSchema), markDelivered);
router.patch('/:id', validateRequest(editMessageSchema), editMsg);
router.delete('/:id', validateRequest(messageIdParamSchema), deleteMsg);

export default router;
