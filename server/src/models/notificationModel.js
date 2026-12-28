import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = [
  'result_published',
  'attendance_shortage',
  'parent_verification',
  'fee_invoice_created',
  'fee_waiver_applied',
  'cc_direct_message',
  'cc_group_message',
  'cc_group_invitation',
  'cc_incoming_call',
  'cc_missed_call'
];

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    type: {
      type: String,
      required: true,
      enum: NOTIFICATION_TYPES,
      index: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500
    },
    entityType: {
      type: String,
      trim: true,
      default: '',
      maxlength: 60
    },
    entityId: {
      type: String,
      trim: true,
      default: '',
      maxlength: 80
    },
    targetRoute: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120
    },
    eventKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true
    },
    readAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'notifications'
  }
);

notificationSchema.index({ recipient: 1, eventKey: 1 }, { unique: true });
notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
