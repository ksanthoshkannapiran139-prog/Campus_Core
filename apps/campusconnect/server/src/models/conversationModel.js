import mongoose from 'mongoose';

export const CONVERSATION_TYPES = ['direct', 'group'];
export const GROUP_CATEGORIES = ['class', 'department', 'staff', 'admin', 'custom'];

const conversationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      required: true,
      enum: CONVERSATION_TYPES,
      index: true
    },
    directPairKey: {
      type: String,
      trim: true
    },
    groupCategory: {
      type: String,
      enum: ['', ...GROUP_CATEGORIES],
      default: ''
    },
    name: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500
    },
    avatarAttachment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcMessageAttachment',
      default: null
    },
    avatarUrl: {
      type: String,
      trim: true,
      default: '',
      maxlength: 300
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
      index: true
    },
    section: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Section',
      default: null,
      index: true
    },
    batch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      default: null
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    lastMessage: {
      messageId: { type: mongoose.Schema.Types.ObjectId, ref: 'CcMessage', default: null },
      text: { type: String, trim: true, default: '', maxlength: 240 },
      sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      senderName: { type: String, trim: true, default: '', maxlength: 120 },
      messageType: { type: String, trim: true, default: 'text', maxlength: 30 },
      sentAt: { type: Date, default: null }
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
      index: true
    },
    onlyAdminsCanPost: {
      type: Boolean,
      default: false
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true
    }
  },
  {
    timestamps: true,
    collection: 'cc_conversations'
  }
);

conversationSchema.index({ directPairKey: 1 }, { unique: true, sparse: true });
conversationSchema.index({ type: 1, lastMessageAt: -1 });
conversationSchema.index({ groupCategory: 1, department: 1 });

export const Conversation = mongoose.model('CcConversation', conversationSchema);
