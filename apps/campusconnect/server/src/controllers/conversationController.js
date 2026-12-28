import { asyncHandler } from '../utils/asyncHandler.js';
import { searchAuthorizedUsers } from '../services/scopeService.js';
import {
  addGroupMembers,
  createGroupConversation,
  createOrGetDirectConversation,
  getConversationDetails,
  leaveGroupConversation,
  listUserConversations,
  removeGroupMember,
  updateGroupConversation,
  updateGroupMemberRole,
  updateMemberConversationSettings
} from '../services/conversationService.js';

function getOnlineSet(req) {
  return req.app.get('socketContext')?.getOnlineUserIds?.() || new Set();
}

function emitConversationEvent(req, conversationId, userIds, event, payload) {
  const io = req.app.get('io');
  if (!io) return;
  if (conversationId) {
    io.to(`conversation:${conversationId}`).emit(event, payload);
  }
  if (Array.isArray(userIds)) {
    for (const uid of userIds) {
      io.to(`user:${uid}`).emit(event, payload);
    }
  }
}

export const searchContacts = asyncHandler(async (req, res) => {
  const users = await searchAuthorizedUsers(req.user, req.validated.query);
  const onlineIds = getOnlineSet(req);
  const enriched = users.map((u) => ({
    id: u._id.toString(),
    name: u.name,
    email: u.email,
    role: u.role,
    isOnline: onlineIds.has(u._id.toString())
  }));

  res.status(200).json({
    success: true,
    message: 'Authorized contacts retrieved',
    data: { users: enriched }
  });
});

export const listConversations = asyncHandler(async (req, res) => {
  const result = await listUserConversations(req.user, req.validated.query, getOnlineSet(req));
  res.status(200).json({
    success: true,
    message: 'Conversations retrieved',
    data: { conversations: result.conversations },
    meta: result.meta
  });
});

export const getConversation = asyncHandler(async (req, res) => {
  const result = await getConversationDetails(req.user, req.validated.params.id, getOnlineSet(req));
  res.status(200).json({
    success: true,
    message: 'Conversation details retrieved',
    data: result
  });
});

export const createDirectConversation = asyncHandler(async (req, res) => {
  const result = await createOrGetDirectConversation(
    req.user,
    req.validated.body.targetUserId,
    getOnlineSet(req)
  );
  if (result.created) {
    emitConversationEvent(
      req,
      null,
      [req.user._id.toString(), req.validated.body.targetUserId],
      'conversation:created',
      { conversation: result.conversation }
    );
  }

  res.status(result.created ? 201 : 200).json({
    success: true,
    message: result.created ? 'Direct conversation created' : 'Direct conversation retrieved',
    data: { conversation: result.conversation, attachments: result.attachments }
  });
});

export const createGroup = asyncHandler(async (req, res) => {
  const result = await createGroupConversation(
    req.user,
    req.validated.body,
    getOnlineSet(req),
    req
  );
  const memberIds = result.conversation.members.map((m) => m.id);
  emitConversationEvent(req, null, memberIds, 'conversation:created', {
    conversation: result.conversation
  });

  res.status(201).json({
    success: true,
    message: 'Group conversation created',
    data: result
  });
});

export const updateGroup = asyncHandler(async (req, res) => {
  const result = await updateGroupConversation(
    req.user,
    req.validated.params.id,
    req.validated.body,
    getOnlineSet(req)
  );
  emitConversationEvent(
    req,
    result.conversation._id,
    null,
    'conversation:updated',
    { conversation: result.conversation }
  );

  res.status(200).json({
    success: true,
    message: 'Group settings updated',
    data: result
  });
});

export const addMembers = asyncHandler(async (req, res) => {
  const result = await addGroupMembers(
    req.user,
    req.validated.params.id,
    req.validated.body.memberIds,
    getOnlineSet(req)
  );
  const memberIds = result.conversation.members.map((m) => m.id);
  emitConversationEvent(
    req,
    result.conversation._id,
    memberIds,
    'conversation:updated',
    { conversation: result.conversation }
  );

  res.status(200).json({
    success: true,
    message: 'Members added to group',
    data: result
  });
});

export const removeMember = asyncHandler(async (req, res) => {
  const { id, userId } = req.validated.params;
  const result = await removeGroupMember(req.user, id, userId, getOnlineSet(req));
  emitConversationEvent(
    req,
    id,
    [userId],
    'conversation:member_removed',
    { conversationId: id, removedUserId: userId, conversation: result.conversation }
  );

  res.status(200).json({
    success: true,
    message: 'Member removed from group',
    data: result
  });
});

export const updateMemberRole = asyncHandler(async (req, res) => {
  const { id, userId } = req.validated.params;
  const result = await updateGroupMemberRole(
    req.user,
    id,
    userId,
    req.validated.body.role,
    getOnlineSet(req)
  );
  emitConversationEvent(req, id, null, 'conversation:updated', { conversation: result.conversation });

  res.status(200).json({
    success: true,
    message: 'Member role updated',
    data: result
  });
});

export const leaveGroup = asyncHandler(async (req, res) => {
  const result = await leaveGroupConversation(req.user, req.validated.params.id);
  emitConversationEvent(
    req,
    req.validated.params.id,
    [req.user._id.toString()],
    'conversation:member_removed',
    { conversationId: req.validated.params.id, removedUserId: req.user._id.toString() }
  );

  res.status(200).json({
    success: true,
    message: 'Left group conversation',
    data: result
  });
});

export const updateMemberSettings = asyncHandler(async (req, res) => {
  const result = await updateMemberConversationSettings(
    req.user,
    req.validated.params.id,
    req.validated.body
  );

  res.status(200).json({
    success: true,
    message: 'Conversation settings updated',
    data: result
  });
});
