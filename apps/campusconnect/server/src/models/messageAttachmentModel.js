import mongoose from 'mongoose';

export const ATTACHMENT_KINDS = ['image', 'pdf', 'document', 'audio'];

const messageAttachmentSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcConversation',
      required: true,
      index: true
    },
    message: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcMessage',
      default: null,
      index: true
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180
    },
    extension: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 16
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 120
    },
    kind: {
      type: String,
      required: true,
      enum: ATTACHMENT_KINDS,
      default: 'document'
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1
    },
    sha256: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64
    },
    storageProvider: {
      type: String,
      required: true,
      enum: ['local'],
      default: 'local'
    },
    storageKey: {
      type: String,
      required: true,
      select: false,
      maxlength: 260
    }
  },
  {
    timestamps: true,
    collection: 'cc_message_attachments'
  }
);

messageAttachmentSchema.index({ conversation: 1, kind: 1, createdAt: -1 });

export const MessageAttachment = mongoose.model('CcMessageAttachment', messageAttachmentSchema);
