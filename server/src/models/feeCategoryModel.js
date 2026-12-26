import mongoose from 'mongoose';

const feeCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    code: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 20 },
    description: { type: String, trim: true, default: '', maxlength: 300 },
    isActive: { type: Boolean, default: true, index: true }
  },
  {
    timestamps: true,
    collection: 'feeCategories'
  }
);

export const FeeCategory = mongoose.model('FeeCategory', feeCategorySchema);
