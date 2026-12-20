import mongoose from 'mongoose';

export const SUBJECT_TYPES = ['theory', 'practical', 'elective', 'lab'];

const subjectSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 150 },
  code: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 20 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
  semester: { type: Number, required: true, min: 1, max: 20 },
  credits: { type: Number, required: true, min: 0, max: 20 },
  type: { type: String, required: true, enum: SUBJECT_TYPES, default: 'theory' },
  maxMarks: { type: Number, required: true, min: 1, max: 1000, default: 100 },
  passMarks: { type: Number, required: true, min: 0, max: 1000, default: 30 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true, collection: 'subjects' });

subjectSchema.index({ course: 1, semester: 1 });

export const Subject = mongoose.model('Subject', subjectSchema);
