import mongoose from 'mongoose';

const ccSessionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true
    },
    family: {
      type: String,
      required: true,
      index: true
    },
    expiresAt: {
      type: Date,
      required: true
    },
    revokedAt: {
      type: Date,
      default: null
    },
    replacedByTokenHash: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'cc_sessions'
  }
);

ccSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CcSession = mongoose.model('CcSession', ccSessionSchema);
