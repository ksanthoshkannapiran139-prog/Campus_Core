import mongoose from 'mongoose';

const feeStructureItemSchema = new mongoose.Schema(
  {
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeCategory', required: true },
    categoryName: { type: String, trim: true, default: '', maxlength: 100 },
    amount: { type: Number, required: true, min: 0 },
    description: { type: String, trim: true, default: '', maxlength: 200 }
  },
  { _id: false }
);

const feeStructureSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 30 },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    academicYear: { type: String, required: true, trim: true, maxlength: 20, index: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', default: null, index: true },
    semester: { type: Number, min: 1, max: 20, default: null },
    defaultDueDate: { type: Date, default: null },
    items: {
      type: [feeStructureItemSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one fee category line item is required'
      }
    },
    totalAmount: { type: Number, required: true, min: 0 },
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  {
    timestamps: true,
    collection: 'feeStructures'
  }
);

feeStructureSchema.index({ course: 1, academicYear: 1, semester: 1 });

export const FeeStructure = mongoose.model('FeeStructure', feeStructureSchema);
