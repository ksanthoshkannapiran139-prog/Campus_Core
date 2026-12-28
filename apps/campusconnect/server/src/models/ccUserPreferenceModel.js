import mongoose from 'mongoose';

const ccUserPreferenceSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true
    },
    muteNotifications: {
      type: Boolean,
      default: false
    },
    showReadReceipts: {
      type: Boolean,
      default: true
    },
    showOnlineStatus: {
      type: Boolean,
      default: true
    },
    desktopAlerts: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true,
    collection: 'cc_user_preferences'
  }
);

export const CcUserPreference = mongoose.model('CcUserPreference', ccUserPreferenceSchema);
