import mongoose from 'mongoose';

export const CALL_TYPES = ['audio', 'video'];
export const CALL_STATUSES = [
  'ringing',
  'accepted',
  'rejected',
  'ended',
  'missed',
  'failed',
  'busy',
  'cancelled'
];

const callSessionSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcConversation',
      required: true,
      index: true
    },
    caller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    callee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    callType: {
      type: String,
      required: true,
      enum: CALL_TYPES
    },
    status: {
      type: String,
      required: true,
      enum: CALL_STATUSES,
      default: 'ringing',
      index: true
    },
    startedAt: {
      type: Date,
      default: Date.now
    },
    answeredAt: {
      type: Date,
      default: null
    },
    endedAt: {
      type: Date,
      default: null
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0
    },
    endedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    endReason: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120
    }
  },
  {
    timestamps: true,
    collection: 'cc_call_sessions'
  }
);

callSessionSchema.index({ caller: 1, createdAt: -1 });
callSessionSchema.index({ callee: 1, createdAt: -1 });

export const CallSession = mongoose.model('CcCallSession', callSessionSchema);
