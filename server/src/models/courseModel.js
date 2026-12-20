import mongoose from 'mongoose';

export const DEGREE_TYPES = ['UG', 'PG', 'Diploma', 'Certificate'];

const courseSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 150 },
  code: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 20 },
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
  degreeType: { type: String, required: true, enum: DEGREE_TYPES, default: 'UG' },
  durationYears: { type: Number, required: true, min: 1, max: 10 },
  totalSemesters: { type: Number, required: true, min: 1, max: 20 },
  description: { type: String, trim: true, default: '', maxlength: 500 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true, collection: 'courses' });

courseSchema.index({ department: 1, name: 1 });

export const Course = mongoose.model('Course', courseSchema);
