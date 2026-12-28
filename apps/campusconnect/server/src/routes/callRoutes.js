import { Router } from 'express';
import {
  acceptCall,
  createCall,
  endCall,
  iceServers,
  listCalls,
  rejectCall
} from '../controllers/callController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  callIdParamSchema,
  createCallSchema,
  endCallSchema,
  listCallsSchema
} from '../validators/callValidator.js';

const router = Router();

router.use(authenticate);

router.get('/ice-servers', iceServers);
router.get('/', validateRequest(listCallsSchema), listCalls);
router.post('/', validateRequest(createCallSchema), createCall);
router.post('/:id/accept', validateRequest(callIdParamSchema), acceptCall);
router.post('/:id/reject', validateRequest(callIdParamSchema), rejectCall);
router.post('/:id/end', validateRequest(endCallSchema), endCall);

export default router;
