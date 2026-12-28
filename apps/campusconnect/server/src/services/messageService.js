import mongoose from 'mongoose';
import { Conversation } from '../models/conversationModel.js';
import { ConversationMember } from '../models/conversationMemberModel.js';
import { Message } from '../models/messageModel.js';
import { MessageAttachment } from '../models/messageAttachmentModel.js';
import { AppError } from '../utils/appError.js';
import { assertActiveMembership } from './conversationService.js';
import { notifyMessageRecipients } from './notificationService.js';

export async function listConversationMessages(user, conversationId, { page = 1, limit = 30, before }) {
  const { conversation } = await assertActiveMembership(conversationId, user._id);

  const filter = { conversation: conversation._id };
  if (before && mongoose.Types.ObjectId.isValid(before)) {
    const anchor = await Message.findOne({ _id: before, conversation: conversation._id })
      .select('createdAt')
      .lean();
    if (anchor) {
      filter.createdAt = { $lt: anchor.createdAt };
    }
  }

  const total = await Message.countDocuments(filter);
  const skip = before ? 0 : (page - 1) * limit;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const messagesDesc = await Message.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip(skip)
    .limit(limit)
    .populate('sender', '_id name role email')
    .populate('attachments', '_id originalName extension mimeType kind sizeBytes createdAt')
    .populate({
      path: 'replyTo',
      select: '_id text sender deletedAt createdAt',
      populate: { path: 'sender', select: '_id name' }
    })
    .lean();

  const messages = messagesDesc.reverse().map((msg) => ({
    ...msg,
    text: msg.deletedAt ? 'This message was deleted' : msg.text
  }));

  return {
    messages,
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1
    }
  };
}

export async function sendMessage(user, conversationId, payload) {
  const { conversation, membership } = await assertActiveMembership(conversationId, user._id);

  if (conversation.type === 'group' && conversation.onlyAdminsCanPost && !['owner', 'admin'].includes(membership.role)) {
    throw new AppError('Only group admins can post announcements in this group', 403, 'FORBIDDEN');
  }

  const activeMembers = await ConversationMember.find({
    conversation: conversation._id,
    isActive: true
  }).lean();

  if (conversation.type === 'direct') {
    const blockedByAnyone = activeMembers.some((m) => m.isBlocked);
    if (blockedByAnyone) {
      throw new AppError('Messaging is disabled because one participant has blocked this conversation', 403, 'CONVERSATION_BLOCKED');
    }
  }

  if (payload.clientMessageId) {
    const existing = await Message.findOne({
      conversation: conversation._id,
      sender: user._id,
      clientMessageId: payload.clientMessageId
    })
      .populate('sender', '_id name role email')
      .populate('attachments', '_id originalName extension mimeType kind sizeBytes createdAt')
      .lean();

    if (existing) {
      return {
        message: existing,
        recipientUserIds: activeMembers
          .filter((m) => m.user.toString() !== user._id.toString())
          .map((m) => m.user.toString()),
        deduplicated: true
      };
    }
  }

  const attachmentIds = payload.attachmentIds || [];
  let messageType = 'text';

  if (attachmentIds.length > 0) {
    const validAttachments = await MessageAttachment.find({
      _id: { $in: attachmentIds },
      conversation: conversation._id,
      uploadedBy: user._id
    }).lean();

    if (validAttachments.length !== attachmentIds.length) {
      throw new AppError('One or more attachments are invalid or unauthorized for this conversation', 400, 'VALIDATION_ERROR');
    }
    if (!payload.text) {
      messageType = 'attachment';
    }
  }

  if (payload.replyTo) {
    const targetReply = await Message.findOne({
      _id: payload.replyTo,
      conversation: conversation._id
    })
      .select('_id')
      .lean();
    if (!targetReply) {
      throw new AppError('Referenced reply message was not found in this conversation', 404, 'NOT_FOUND');
    }
  }

  const now = new Date();
  let createdMessage;
  try {
    createdMessage = await Message.create({
      conversation: conversation._id,
      sender: user._id,
      clientMessageId: payload.clientMessageId || undefined,
      messageType,
      text: payload.text || '',
      attachments: attachmentIds,
      replyTo: payload.replyTo || null,
      deliveredTo: [{ user: user._id, deliveredAt: now }],
      readBy: [{ user: user._id, readAt: now }]
    });
  } catch (err) {
    if (err?.code === 11000 && payload.clientMessageId) {
      const existing = await Message.findOne({
        conversation: conversation._id,
        sender: user._id,
        clientMessageId: payload.clientMessageId
      })
        .populate('sender', '_id name role email')
        .populate('attachments', '_id originalName extension mimeType kind sizeBytes createdAt')
        .lean();
      return {
        message: existing,
        recipientUserIds: activeMembers
          .filter((m) => m.user.toString() !== user._id.toString())
          .map((m) => m.user.toString()),
        deduplicated: true
      };
    }
    throw err;
  }

  if (attachmentIds.length > 0) {
    await MessageAttachment.updateMany(
      { _id: { $in: attachmentIds } },
      { $set: { message: createdMessage._id } }
    );
  }

  const previewText = (payload.text || 'Shared an attachment').slice(0, 200);
  await Promise.all([
    Conversation.updateOne(
      { _id: conversation._id },
      {
        $set: {
          lastMessage: {
            messageId: createdMessage._id,
            text: previewText,
            sender: user._id,
            senderName: user.name,
            messageType,
            sentAt: createdMessage.createdAt || now
          },
          lastMessageAt: createdMessage.createdAt || now
        }
      }
    ),
    ConversationMember.updateMany(
      {
        conversation: conversation._id,
        user: { $ne: user._id },
        isActive: true
      },
      { $inc: { unreadCount: 1 } }
    )
  ]);

  const populated = await Message.findById(createdMessage._id)
    .populate('sender', '_id name role email')
    .populate('attachments', '_id originalName extension mimeType kind sizeBytes createdAt')
    .populate({
      path: 'replyTo',
      select: '_id text sender deletedAt createdAt',
      populate: { path: 'sender', select: '_id name' }
    })
    .lean();

  const recipientUserIds = activeMembers
    .filter((m) => m.user.toString() !== user._id.toString())
    .map((m) => m.user.toString());

  await notifyMessageRecipients({
    conversation,
    message: populated,
    sender: user,
    recipientUserIds
  });

  return {
    message: populated,
    recipientUserIds,
    deduplicated: false
  };
}

export async function markMessageDelivered(user, messageId) {
  if (!mongoose.Types.ObjectId.isValid(messageId)) {
    throw new AppError('Invalid message identifier', 400, 'VALIDATION_ERROR');
  }

  const msg = await Message.findById(messageId).select('_id conversation sender deliveredTo').lean();
  if (!msg) {
    throw new AppError('Message not found', 404, 'NOT_FOUND');
  }

  await assertActiveMembership(msg.conversation, user._id);

  const alreadyDelivered = (msg.deliveredTo || []).some(
    (entry) => entry.user.toString() === user._id.toString()
  );
  if (!alreadyDelivered) {
    await Message.updateOne(
      { _id: msg._id, 'deliveredTo.user': { $ne: user._id } },
      { $push: { deliveredTo: { user: user._id, deliveredAt: new Date() } } }
    );
  }

  return {
    messageId: msg._id.toString(),
    conversationId: msg.conversation.toString(),
    userId: user._id.toString(),
    deliveredAt: new Date().toISOString()
  };
}

export async function markConversationRead(user, conversationId, lastReadMessageId = null) {
  const { conversation, membership } = await assertActiveMembership(conversationId, user._id);
  const now = new Date();

  const msgFilter = {
    conversation: conversation._id,
    'readBy.user': { $ne: user._id }
  };
  if (lastReadMessageId && mongoose.Types.ObjectId.isValid(lastReadMessageId)) {
    const anchor = await Message.findOne({ _id: lastReadMessageId, conversation: conversation._id })
      .select('createdAt')
      .lean();
    if (anchor) {
      msgFilter.createdAt = { $lte: anchor.createdAt };
    }
  }

  await Promise.all([
    Message.updateMany(msgFilter, {
      $push: { readBy: { user: user._id, readAt: now } },
      $addToSet: { deliveredTo: { user: user._id, deliveredAt: now } }
    }),
    ConversationMember.updateOne(
      { _id: membership._id },
      {
        $set: {
          unreadCount: 0,
          lastReadAt: now,
          ...(lastReadMessageId ? { lastReadMessage: lastReadMessageId } : {})
        }
      }
    )
  ]);

  return {
    conversationId: conversation._id.toString(),
    userId: user._id.toString(),
    readAt: now.toISOString(),
    lastReadMessageId
  };
}

export async function editMessage(user, messageId, nextText) {
  if (!mongoose.Types.ObjectId.isValid(messageId)) {
    throw new AppError('Invalid message identifier', 400, 'VALIDATION_ERROR');
  }
  const msg = await Message.findById(messageId);
  if (!msg) {
    throw new AppError('Message not found', 404, 'NOT_FOUND');
  }
  await assertActiveMembership(msg.conversation, user._id);

  if (msg.sender.toString() !== user._id.toString()) {
    throw new AppError('You can only edit your own messages', 403, 'FORBIDDEN');
  }
  if (msg.deletedAt) {
    throw new AppError('Deleted messages cannot be edited', 400, 'VALIDATION_ERROR');
  }

  msg.text = nextText;
  msg.editedAt = new Date();
  await msg.save();

  await Conversation.updateOne(
    { _id: msg.conversation, 'lastMessage.messageId': msg._id },
    { $set: { 'lastMessage.text': nextText.slice(0, 200) } }
  );

  return Message.findById(msg._id)
    .populate('sender', '_id name role email')
    .populate('attachments', '_id originalName extension mimeType kind sizeBytes createdAt')
    .lean();
}

export async function deleteMessage(user, messageId) {
  if (!mongoose.Types.ObjectId.isValid(messageId)) {
    throw new AppError('Invalid message identifier', 400, 'VALIDATION_ERROR');
  }
  const msg = await Message.findById(messageId);
  if (!msg) {
    throw new AppError('Message not found', 404, 'NOT_FOUND');
  }
  const { membership } = await assertActiveMembership(msg.conversation, user._id);

  const isOwnerOrAdmin = ['owner', 'admin'].includes(membership.role);
  if (msg.sender.toString() !== user._id.toString() && !isOwnerOrAdmin) {
    throw new AppError('You do not have permission to delete this message', 403, 'FORBIDDEN');
  }

  if (!msg.deletedAt) {
    msg.deletedAt = new Date();
    msg.text = '';
    await msg.save();

    await Conversation.updateOne(
      { _id: msg.conversation, 'lastMessage.messageId': msg._id },
      { $set: { 'lastMessage.text': 'This message was deleted' } }
    );
  }

  return {
    messageId: msg._id.toString(),
    conversationId: msg.conversation.toString(),
    deletedAt: msg.deletedAt
  };
}
