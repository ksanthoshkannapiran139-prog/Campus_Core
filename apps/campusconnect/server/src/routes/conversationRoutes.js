import { Router } from 'express';
import {
  addMembers,
  createDirectConversation,
  createGroup,
  getConversation,
  leaveGroup,
  listConversations,
  removeMember,
  searchContacts,
  updateGroup,
  updateMemberRole,
  updateMemberSettings
} from '../controllers/conversationController.js';
import { createMessage, listMessages, markRead } from '../controllers/messageController.js';
import { listAttachments, uploadAttachment } from '../controllers/fileController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { attachmentUploadMiddleware } from '../utils/fileSecurityUtils.js';
import {
  addGroupMembersSchema,
  conversationIdParamSchema,
  createDirectConversationSchema,
  createGroupConversationSchema,
  listConversationsSchema,
  removeGroupMemberSchema,
  searchUsersSchema,
  updateGroupSchema,
  updateMemberRoleSchema,
  updateMemberSettingsSchema
} from '../validators/conversationValidator.js';
import { listMessagesSchema, markReadSchema, sendMessageSchema } from '../validators/messageValidator.js';
import { listConversationAttachmentsSchema } from '../validators/fileValidator.js';

const router = Router();

router.use(authenticate);

router.get('/users/search', validateRequest(searchUsersSchema), searchContacts);
router.get('/', validateRequest(listConversationsSchema), listConversations);
router.post('/direct', validateRequest(createDirectConversationSchema), createDirectConversation);
router.post('/groups', validateRequest(createGroupConversationSchema), createGroup);

router.get('/:id', validateRequest(conversationIdParamSchema), getConversation);
router.patch('/:id', validateRequest(updateGroupSchema), updateGroup);
router.post('/:id/members', validateRequest(addGroupMembersSchema), addMembers);
router.delete('/:id/members/:userId', validateRequest(removeGroupMemberSchema), removeMember);
router.patch('/:id/members/:userId/role', validateRequest(updateMemberRoleSchema), updateMemberRole);
router.post('/:id/leave', validateRequest(conversationIdParamSchema), leaveGroup);
router.patch('/:id/settings', validateRequest(updateMemberSettingsSchema), updateMemberSettings);

router.get('/:id/messages', validateRequest(listMessagesSchema), listMessages);
router.post('/:id/messages', validateRequest(sendMessageSchema), createMessage);
router.post('/:id/read', validateRequest(markReadSchema), markRead);

router.get('/:id/attachments', validateRequest(listConversationAttachmentsSchema), listAttachments);
router.post(
  '/:id/attachments',
  validateRequest(conversationIdParamSchema),
  attachmentUploadMiddleware('file'),
  uploadAttachment
);

export default router;
