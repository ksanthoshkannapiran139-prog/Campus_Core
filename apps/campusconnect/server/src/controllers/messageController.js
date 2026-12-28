import { asyncHandler } from '../utils/asyncHandler.js';
import {
  deleteMessage,
  editMessage,
  listConversationMessages,
  markConversationRead,
  markMessageDelivered,
  sendMessage
} from '../services/messageService.js';

export const listMessages = asyncHandler(async (req, res) => {
  const result = await listConversationMessages(
    req.user,
    req.validated.params.id,
    req.validated.query
  );
  res.status(200).json({
    success: true,
    message: 'Messages retrieved',
    data: { messages: result.messages },
    meta: result.meta
  });
});

export const createMessage = asyncHandler(async (req, res) => {
  const convId = req.validated.params.id;
  const result = await sendMessage(req.user, convId, req.validated.body);

  const io = req.app.get('io');
  if (io && !result.deduplicated) {
    const payload = { conversationId: convId, message: result.message };
    io.to(`conversation:${convId}`).emit('message:new', payload);
    for (const uid of result.recipientUserIds) {
      io.to(`user:${uid}`).emit('message:new', payload);
    }
  }

  res.status(result.deduplicated ? 200 : 201).json({
    success: true,
    message: result.deduplicated ? 'Message already delivered' : 'Message sent',
    data: { message: result.message }
  });
});

export const markRead = asyncHandler(async (req, res) => {
  const convId = req.validated.params.id;
  const result = await markConversationRead(
    req.user,
    convId,
    req.validated?.body?.lastReadMessageId || null
  );

  const io = req.app.get('io');
  if (io) {
    io.to(`conversation:${convId}`).emit('receipt:read', result);
  }

  res.status(200).json({
    success: true,
    message: 'Conversation marked as read',
    data: result
  });
});

export const markDelivered = asyncHandler(async (req, res) => {
  const result = await markMessageDelivered(req.user, req.validated.params.id);
  const io = req.app.get('io');
  if (io) {
    io.to(`conversation:${result.conversationId}`).emit('receipt:delivered', result);
  }

  res.status(200).json({
    success: true,
    message: 'Delivery acknowledged',
    data: result
  });
});

export const editMsg = asyncHandler(async (req, res) => {
  const updated = await editMessage(
    req.user,
    req.validated.params.id,
    req.validated.body.text
  );

  const io = req.app.get('io');
  if (io) {
    io.to(`conversation:${updated.conversation.toString()}`).emit('message:updated', {
      conversationId: updated.conversation.toString(),
      message: updated
    });
  }

  res.status(200).json({
    success: true,
    message: 'Message updated',
    data: { message: updated }
  });
});

export const deleteMsg = asyncHandler(async (req, res) => {
  const result = await deleteMessage(req.user, req.validated.params.id);
  const io = req.app.get('io');
  if (io) {
    io.to(`conversation:${result.conversationId}`).emit('message:deleted', result);
  }

  res.status(200).json({
    success: true,
    message: 'Message deleted',
    data: result
  });
});
