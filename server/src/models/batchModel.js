import mongoose from 'mongoose';

const batchSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  startYear: { type: Number, required: true, min: 1990, max: 2100 },
  endYear: { type: Number, required: true, min: 1990, max: 2110 },
  currentSemester: { type: Number, required: true, min: 1, max: 20, default: 1 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true, collection: 'batches' });

batchSchema.index({ course: 1, name: 1 }, { unique: true });

export const Batch = mongoose.model('Batch', batchSchema);
