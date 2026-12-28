import mongoose from 'mongoose';

export const MEMBER_ROLES = ['owner', 'admin', 'member'];

const conversationMemberSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcConversation',
      required: true,
      index: true
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    role: {
      type: String,
      required: true,
      enum: MEMBER_ROLES,
      default: 'member'
    },
    joinedAt: {
      type: Date,
      default: Date.now
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    lastReadAt: {
      type: Date,
      default: null
    },
    lastReadMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcMessage',
      default: null
    },
    unreadCount: {
      type: Number,
      default: 0,
      min: 0
    },
    mutedUntil: {
      type: Date,
      default: null
    },
    isBlocked: {
      type: Boolean,
      default: false
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true
    },
    leftAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'cc_conversation_members'
  }
);

conversationMemberSchema.index({ conversation: 1, user: 1 }, { unique: true });
conversationMemberSchema.index({ user: 1, isActive: 1, updatedAt: -1 });
conversationMemberSchema.index({ conversation: 1, isActive: 1 });

export const ConversationMember = mongoose.model('CcConversationMember', conversationMemberSchema);
