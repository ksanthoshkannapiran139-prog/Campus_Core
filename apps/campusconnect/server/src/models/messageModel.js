import mongoose from 'mongoose';

export const MESSAGE_TYPES = ['text', 'attachment', 'system', 'call_log'];

const deliverySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    deliveredAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const readSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    readAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcConversation',
      required: true,
      index: true
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    clientMessageId: {
      type: String,
      trim: true,
      maxlength: 80
    },
    messageType: {
      type: String,
      required: true,
      enum: MESSAGE_TYPES,
      default: 'text'
    },
    text: {
      type: String,
      trim: true,
      default: '',
      maxlength: 4000
    },
    attachments: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'CcMessageAttachment'
      }
    ],
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CcMessage',
      default: null
    },
    deliveredTo: {
      type: [deliverySchema],
      default: []
    },
    readBy: {
      type: [readSchema],
      default: []
    },
    editedAt: {
      type: Date,
      default: null
    },
    deletedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'cc_messages'
  }
);

messageSchema.index({ conversation: 1, createdAt: -1 });
messageSchema.index(
  { conversation: 1, sender: 1, clientMessageId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientMessageId: { $type: 'string' } }
  }
);

export const Message = mongoose.model('CcMessage', messageSchema);
