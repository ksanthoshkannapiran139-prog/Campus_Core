import mongoose from 'mongoose';

const sectionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, uppercase: true, maxlength: 30 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
  semester: { type: Number, required: true, min: 1, max: 20 },
  classAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
  capacity: { type: Number, required: true, min: 1, max: 500, default: 60 },
  room: { type: String, trim: true, default: '', maxlength: 50 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true, collection: 'sections' });

sectionSchema.index({ batch: 1, semester: 1, name: 1 }, { unique: true });

export const Section = mongoose.model('Section', sectionSchema);
