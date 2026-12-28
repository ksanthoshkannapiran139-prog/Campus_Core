import mongoose from 'mongoose';
import { MessageAttachment } from '../models/messageAttachmentModel.js';
import { AppError } from '../utils/appError.js';
import { validateAttachmentFile } from '../utils/fileSecurityUtils.js';
import { generateServerStorageKey } from '../storage/localStorageProvider.js';
import { getStorageProvider } from '../storage/storageProvider.js';
import { assertActiveMembership } from './conversationService.js';

export function serializeAttachment(doc) {
  return {
    _id: doc._id.toString(),
    conversation: doc.conversation?.toString(),
    message: doc.message?.toString() || null,
    uploadedBy: doc.uploadedBy,
    originalName: doc.originalName,
    extension: doc.extension,
    mimeType: doc.mimeType,
    kind: doc.kind,
    sizeBytes: doc.sizeBytes,
    createdAt: doc.createdAt
  };
}

export async function uploadConversationAttachment({ user, conversationId, file, storageProvider = getStorageProvider() }) {
  const { conversation } = await assertActiveMembership(conversationId, user._id);
  const validated = validateAttachmentFile(file);
  const storageKey = generateServerStorageKey({
    conversationId: conversation._id.toString(),
    extension: validated.extension
  });

  await storageProvider.saveFile({
    buffer: file.buffer,
    storageKey
  });

  try {
    const created = await MessageAttachment.create({
      conversation: conversation._id,
      uploadedBy: user._id,
      originalName: validated.originalName,
      extension: validated.extension,
      mimeType: validated.mimeType,
      kind: validated.kind,
      sizeBytes: validated.sizeBytes,
      sha256: validated.sha256,
      storageProvider: storageProvider.providerName,
      storageKey
    });

    return serializeAttachment(created);
  } catch (err) {
    await storageProvider.deleteFile({ storageKey }).catch(() => {});
    throw err;
  }
}

export async function listConversationAttachments(user, conversationId, { kind = 'all', page = 1, limit = 24 }) {
  const { conversation } = await assertActiveMembership(conversationId, user._id);
  const filter = { conversation: conversation._id };
  if (kind && kind !== 'all') {
    filter.kind = kind;
  }

  const total = await MessageAttachment.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const skip = (page - 1) * limit;

  const attachments = await MessageAttachment.find(filter)
    .select('_id conversation message uploadedBy originalName extension mimeType kind sizeBytes createdAt')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate('uploadedBy', '_id name role')
    .lean();

  return {
    attachments,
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

export async function getAuthorizedAttachmentStream(user, attachmentId, storageProvider = getStorageProvider()) {
  if (!mongoose.Types.ObjectId.isValid(attachmentId)) {
    throw new AppError('Invalid attachment identifier', 400, 'VALIDATION_ERROR');
  }

  const attachment = await MessageAttachment.findById(attachmentId)
    .select('+storageKey')
    .lean();

  if (!attachment) {
    throw new AppError('Attachment not found', 404, 'NOT_FOUND');
  }

  await assertActiveMembership(attachment.conversation, user._id);

  let stream;
  try {
    stream = await storageProvider.readFileStream({ storageKey: attachment.storageKey });
  } catch {
    throw new AppError('Attachment payload is unavailable on storage', 404, 'NOT_FOUND');
  }

  return {
    attachment: serializeAttachment(attachment),
    stream
  };
}
