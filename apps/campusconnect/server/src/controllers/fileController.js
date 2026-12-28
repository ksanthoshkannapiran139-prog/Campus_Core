import { asyncHandler } from '../utils/asyncHandler.js';
import {
  getAuthorizedAttachmentStream,
  listConversationAttachments,
  uploadConversationAttachment
} from '../services/fileService.js';

export const uploadAttachment = asyncHandler(async (req, res) => {
  const attachment = await uploadConversationAttachment({
    user: req.user,
    conversationId: req.validated.params.id,
    file: req.file
  });

  res.status(201).json({
    success: true,
    message: 'Attachment uploaded',
    data: { attachment }
  });
});

export const listAttachments = asyncHandler(async (req, res) => {
  const result = await listConversationAttachments(
    req.user,
    req.validated.params.id,
    req.validated.query
  );
  res.status(200).json({
    success: true,
    message: 'Conversation attachments retrieved',
    data: { attachments: result.attachments },
    meta: result.meta
  });
});

export const downloadAttachment = asyncHandler(async (req, res) => {
  const { attachment, stream } = await getAuthorizedAttachmentStream(
    req.user,
    req.validated.params.id
  );

  const encodedName = encodeURIComponent(attachment.originalName);
  res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`);

  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'Failed to stream attachment', code: 'STREAM_ERROR' });
    } else {
      res.end();
    }
  });
  stream.pipe(res);
});
