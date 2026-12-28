import mongoose from 'mongoose';

const ccAuthHandoffSchema = new mongoose.Schema(
  {
    codeHash: {
      type: String,
      required: true,
      unique: true
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    expiresAt: {
      type: Date,
      required: true
    },
    consumedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'cc_auth_handoffs'
  }
);

ccAuthHandoffSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CcAuthHandoff =
  mongoose.models.CcAuthHandoff || mongoose.model('CcAuthHandoff', ccAuthHandoffSchema);
